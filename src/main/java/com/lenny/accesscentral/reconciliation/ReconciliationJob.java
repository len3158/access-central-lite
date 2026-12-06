package com.lenny.accesscentral.reconciliation;

import static com.lenny.accesscentral.audit.AuditAction.ESCALATED;
import static com.lenny.accesscentral.audit.AuditAction.RECONCILIATION_FLAGGED;

import com.lenny.accesscentral.access.AccessRequestRepository;
import com.lenny.accesscentral.audit.AuditService;
import com.lenny.accesscentral.entitlement.Entitlement;
import com.lenny.accesscentral.entitlement.EntitlementRepository;
import com.lenny.accesscentral.entitlement.EntitlementStatus;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The safety net behind the retries. Escalates every revocation that is still REVOKE_PENDING and
 * - has run out of automatic attempts, or
 * - has been pending longer than max-pending-age, whatever the attempt count (catches retries that
 *   silently stalled: a bug, the scheduler down).
 * Each entitlement is escalated once.
 *
 * Limit: this checks our own records only. Full IAM reconciliation would also read each target system's
 * real access list and compare, to catch drift such as access granted directly in the target system.
 */
@Component
public class ReconciliationJob {

    public static final String ACTOR = "system:reconciliation";
    /** Same logger as other security events, so production can route escalations to the SIEM / on-call. */
    private static final Logger SECURITY_EVENTS = LoggerFactory.getLogger("security-events");

    private final EntitlementRepository entitlements;
    private final AccessRequestRepository requests;
    private final AuditService audit;
    private final Clock clock;
    private final TransactionTemplate tx;
    private final int maxAttempts;
    private final Duration maxPendingAge;

    public ReconciliationJob(EntitlementRepository entitlements, AccessRequestRepository requests,
                             AuditService audit, Clock clock, PlatformTransactionManager txManager,
                             @Value("${access.revocation.max-attempts}") int maxAttempts,
                             @Value("${access.revocation.max-pending-age}") Duration maxPendingAge) {
        this.entitlements = entitlements;
        this.requests = requests;
        this.audit = audit;
        this.clock = clock;
        this.tx = new TransactionTemplate(txManager);
        this.maxAttempts = maxAttempts;
        this.maxPendingAge = maxPendingAge;
    }

    public void run() {
        for (Entitlement candidate : entitlements.findByStatusOrderById(EntitlementStatus.REVOKE_PENDING)) {
            tx.executeWithoutResult(status -> escalateIfStuck(candidate.getRequestId()));
        }
    }

    private void escalateIfStuck(Long requestId) {
        requests.findByIdForUpdate(requestId).orElseThrow(); // same lock as revocation, re-read under it
        Entitlement e = entitlements.findByRequestId(requestId).orElseThrow();
        if (e.getStatus() != EntitlementStatus.REVOKE_PENDING || e.isEscalated()) {
            return;
        }
        Instant now = clock.instant();
        boolean exhausted = e.getRevokeAttempts() >= maxAttempts && e.getNextAttemptAt() == null;
        boolean tooOld = e.getRevokeRequestedAt().plus(maxPendingAge).isBefore(now);
        if (!exhausted && !tooOld) {
            return;
        }
        e.escalate(now);
        String why = exhausted
                ? e.getRevokeAttempts() + " attempts failed; last error: " + e.getLastError()
                : "Pending longer than " + maxPendingAge;
        audit.record(ACTOR, RECONCILIATION_FLAGGED, "ENTITLEMENT", e.getId(),
                e.getUserId() + " may still have " + e.getRole() + " on " + e.getTargetSystem() + ". " + why);
        audit.record(ACTOR, ESCALATED, "ENTITLEMENT", e.getId(), "Needs manual follow-up");
        SECURITY_EVENTS.warn("ESCALATED entitlement {}: {} may still have {} on {}. {}",
                e.getId(), e.getUserId(), e.getRole(), e.getTargetSystem(), why);
    }
}
