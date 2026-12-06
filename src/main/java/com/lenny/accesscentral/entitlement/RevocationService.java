package com.lenny.accesscentral.entitlement;

import static com.lenny.accesscentral.audit.AuditAction.REVOKE_COMPLETED;
import static com.lenny.accesscentral.audit.AuditAction.REVOKE_FAILED;
import static com.lenny.accesscentral.audit.AuditAction.REVOKE_REQUESTED;
import static com.lenny.accesscentral.audit.AuditAction.REVOKE_RETRIED;
import static org.springframework.http.HttpStatus.CONFLICT;
import static org.springframework.http.HttpStatus.FORBIDDEN;
import static org.springframework.http.HttpStatus.NOT_FOUND;

import com.lenny.accesscentral.access.AccessRequest;
import com.lenny.accesscentral.access.AccessRequestRepository;
import com.lenny.accesscentral.audit.AuditService;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Revokes an entitlement on the downstream system, in three phases:
 *   1. TRANSACTION: mark REVOKE_PENDING, claims an attempt, audit. Commit.
 *   2. NO TRANSACTION: call the downstream system.
 *   3. TRANSACTION: record the outcome (REVOKED, or a failure with the next retry time). Commit.
 *
 * Why not do it in one transaction ? Because  a slow or hung downstream system would hold our row lock the whole time,
 * and a crash before the final commit would erase the fact that a revoke was ever requested.
 * With three phases, a crash at any point leaves the entitlement REVOKE_PENDING: never ACTIVE and
 * forgotten, never REVOKED without the downstream system's confirmation.
 *
 * Failed attempts are retried with exponential backoff (3s, then 6s), 3 attempts in total including
 * the first. After that, ReconciliationJob escalates to a person.
 */
@Service
public class RevocationService {

    public static final String RETRY_ACTOR = "system:retry-scheduler";
    private static final String ENTITY = "ENTITLEMENT";
    private static final Logger log = LoggerFactory.getLogger(RevocationService.class);

    /** Everything phase 2 needs, captured in phase 1, so the downstream call holds no database state. */
    private record Attempt(Long requestId, Long entitlementId, String userId, String targetSystem,
                           String role, int number, String actorId) {
    }

    private final AccessRequestRepository requests;
    private final EntitlementRepository entitlements;
    private final DownstreamAdapter downstream;
    private final AuditService audit;
    private final Clock clock;
    private final TransactionTemplate tx;
    private final int maxAttempts;
    private final Duration initialBackoff;
    private final Duration claimLease;

    public RevocationService(AccessRequestRepository requests, EntitlementRepository entitlements,
                             DownstreamAdapter downstream, AuditService audit, Clock clock,
                             PlatformTransactionManager txManager,
                             @Value("${access.revocation.max-attempts}") int maxAttempts,
                             @Value("${access.revocation.initial-backoff}") Duration initialBackoff,
                             @Value("${access.revocation.claim-lease}") Duration claimLease) {
        this.requests = requests;
        this.entitlements = entitlements;
        this.downstream = downstream;
        this.audit = audit;
        this.clock = clock;
        this.tx = new TransactionTemplate(txManager);
        this.maxAttempts = maxAttempts;
        this.initialBackoff = initialBackoff;
        this.claimLease = claimLease;
    }

    /**
     * Who may revoke: any approver, or the owner of the access. Separation of duties doesn't apply:
     * removing access is the safe direction, nobody abuses the system by giving up their own access.
     *
     * Idempotent: revoking an already revoked entitlement, or one with an attempt already scheduled, does
     * nothing. Revoking one whose automatic retries are exhausted (or escalated) is a manual retry: one more
     * attempt, for after a person has fixed the downstream system.
     */
    public void revoke(Long requestId, String actorId, boolean actorIsApprover, boolean actorSeesEveryone) {
        Attempt attempt = tx.execute(status -> {
            AccessRequest request = lock(requestId);
            if (!actorIsApprover && !request.getRequesterId().equals(actorId)) {
                // Someone who can't even see this request gets the same 404 as for a missing one.
                throw actorSeesEveryone
                        ? new ResponseStatusException(FORBIDDEN, "Only an approver or the owner can revoke")
                        : notFound(requestId);
            }
            Entitlement e = entitlements.findByRequestId(requestId).orElseThrow(() ->
                    new ResponseStatusException(CONFLICT, "Request has no entitlement to revoke"));
            Instant now = clock.instant();
            if (e.getStatus() == EntitlementStatus.ACTIVE) {
                e.markRevokePending(now);
                request.markRevokePending();
                audit.record(actorId, REVOKE_REQUESTED, ENTITY, e.getId(),
                        "Revoke requested for " + e.getRole() + " on " + e.getTargetSystem() + " for " + e.getUserId());
                return claim(request, e, actorId, now);
            }
            if (e.getStatus() == EntitlementStatus.REVOKE_PENDING && e.getNextAttemptAt() == null) {
                audit.record(actorId, REVOKE_RETRIED, ENTITY, e.getId(),
                        "Manual retry after " + e.getRevokeAttempts() + " attempts");
                return claim(request, e, actorId, now);
            }
            return null; // already REVOKED, or an attempt is already scheduled or in flight
        });
        if (attempt != null) {
            execute(attempt);
        }
    }

    /** Called by the scheduler: retries every pending revocation whose backoff has elapsed. */
    public void retryDue() {
        for (Entitlement due : entitlements.findByStatusAndNextAttemptAtLessThanEqualOrderById(
                EntitlementStatus.REVOKE_PENDING, clock.instant())) {
            try {
                retry(due.getRequestId());
            } catch (RuntimeException ex) {
                // One bad record must not stop the others.
                log.error("Retry failed for entitlement {}", due.getId(), ex);
            }
        }
    }

    private void retry(Long requestId) {
        Attempt attempt = tx.execute(status -> {
            AccessRequest request = lock(requestId);
            Entitlement e = entitlements.findByRequestId(requestId).orElseThrow();
            Instant now = clock.instant();
            // Re-check under the lock: another worker may have taken or finished it in the meantime.
            if (e.getStatus() != EntitlementStatus.REVOKE_PENDING || e.getNextAttemptAt() == null
                    || e.getNextAttemptAt().isAfter(now)) {
                return null;
            }
            if (e.getRevokeAttempts() >= maxAttempts) {
                // The last allowed attempt's lease ran out with no outcome recorded (the app crashed mid-call).
                // Stop here; ReconciliationJob will escalate.
                e.markFailed("No outcome recorded for attempt " + e.getRevokeAttempts(), null);
                audit.record(RETRY_ACTOR, REVOKE_FAILED, ENTITY, e.getId(), e.getLastError());
                return null;
            }
            audit.record(RETRY_ACTOR, REVOKE_RETRIED, ENTITY, e.getId(),
                    "Attempt " + (e.getRevokeAttempts() + 1) + " of " + maxAttempts);
            return claim(request, e, RETRY_ACTOR, now);
        });
        if (attempt != null) {
            execute(attempt);
        }
    }

    private Attempt claim(AccessRequest request, Entitlement e, String actorId, Instant now) {
        e.claimAttempt(now.plus(claimLease));
        return new Attempt(request.getId(), e.getId(), e.getUserId(), e.getTargetSystem(), e.getRole(),
                e.getRevokeAttempts(), actorId);
    }

    /** Phase 2: the downstream call, with no transaction and no lock held. */
    private void execute(Attempt attempt) {
        String failure = null;
        try {
            downstream.revoke(attempt.userId(), attempt.targetSystem(), attempt.role());
        } catch (RuntimeException ex) {
            failure = ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName();
        }
        recordOutcome(attempt, failure);
    }

    /** Phase 3. Backoff doubles per attempt: initialBackoff x 1, x 2, x 4 ... */
    private void recordOutcome(Attempt attempt, String failure) {
        tx.executeWithoutResult(status -> {
            AccessRequest request = lock(attempt.requestId());
            Entitlement e = entitlements.findByRequestId(attempt.requestId()).orElseThrow();
            if (e.getStatus() != EntitlementStatus.REVOKE_PENDING) {
                return;
            }
            Instant now = clock.instant();
            if (failure == null) {
                e.markRevoked(now);
                request.markRevoked();
                audit.record(attempt.actorId(), REVOKE_COMPLETED, ENTITY, e.getId(),
                        "Downstream confirmed on attempt " + attempt.number());
            } else {
                boolean retryLeft = attempt.number() < maxAttempts && !e.isEscalated();
                Instant retryAt = retryLeft
                        ? now.plus(initialBackoff.multipliedBy(1L << (attempt.number() - 1)))
                        : null;
                e.markFailed(failure, retryAt);
                audit.record(attempt.actorId(), REVOKE_FAILED, ENTITY, e.getId(),
                        "Attempt " + attempt.number() + " failed: " + failure
                                + (retryAt == null ? ". No automatic retry left." : ". Next attempt at " + retryAt));
            }
        });
    }

    /** Same lock as approvals take, so a revoke and a late duplicate approval can never interleave. */
    private AccessRequest lock(Long requestId) {
        return requests.findByIdForUpdate(requestId).orElseThrow(() -> notFound(requestId));
    }

    private static ResponseStatusException notFound(Long requestId) {
        return new ResponseStatusException(NOT_FOUND, "No access request " + requestId);
    }
}
