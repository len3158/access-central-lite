package com.lenny.accesscentral.access;

import static com.lenny.accesscentral.audit.AuditAction.APPROVED;
import static com.lenny.accesscentral.audit.AuditAction.PROVISIONED;
import static com.lenny.accesscentral.audit.AuditAction.REJECTED;
import static com.lenny.accesscentral.audit.AuditAction.REQUEST_CREATED;
import static org.springframework.http.HttpStatus.BAD_REQUEST;
import static org.springframework.http.HttpStatus.CONFLICT;
import static org.springframework.http.HttpStatus.FORBIDDEN;
import static org.springframework.http.HttpStatus.NOT_FOUND;
import static org.springframework.http.HttpStatus.UNPROCESSABLE_ENTITY;

import com.lenny.accesscentral.audit.AuditService;
import com.lenny.accesscentral.entitlement.Entitlement;
import com.lenny.accesscentral.entitlement.EntitlementRepository;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Clock;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AccessRequestService {

    /** The request body. Sizes match the column sizes in V1__init.sql. */
    public record NewAccessRequest(
            @NotBlank @Size(max = 100) String requesterId,
            @NotBlank @Size(max = 100) String targetSystem,
            @NotBlank @Size(max = 100) String roleRequested,
            @NotBlank @Size(max = 500) String justification) {
    }

    /** created = false means the key was seen before but nothing new was written (request retry). */
    public record CreateResult(AccessRequest request, boolean created) {
    }

    static final String ENTITY = "ACCESS_REQUEST";
    static final String ENTITLEMENT_ENTITY = "ENTITLEMENT";

    /**
     * Security events (not audit entries) go to their own named logger, so in production they can be
     * routed to the security monitoring system (SIEM) by logging config alone, without a code change.
     */
    private static final Logger SECURITY_EVENTS = LoggerFactory.getLogger("security-events");

    private final AccessRequestRepository requests;
    private final EntitlementRepository entitlements;
    private final AuditService audit;
    private final Clock clock;
    private final TransactionTemplate tx;
    private final Set<String> knownSystems;

    public AccessRequestService(AccessRequestRepository requests, EntitlementRepository entitlements,
                                AuditService audit, Clock clock, PlatformTransactionManager txManager,
                                @Value("${access.systems}") Set<String> knownSystems) {
        this.requests = requests;
        this.entitlements = entitlements;
        this.audit = audit;
        this.clock = clock;
        this.tx = new TransactionTemplate(txManager);
        this.knownSystems = knownSystems;
    }

    /**
     * Creates an access request exactly once per Idempotency-Key.
     * When a client sends a request, we save it, but the response can fail. If the client
     * can't tell whether the request worked, it will reply with the SAME key. A second session access must not be
     * created to avoid deduplication of sessions.
     */
    public CreateResult create(String actorId, String idempotencyKey, NewAccessRequest input) {
        String key = canonicalKey(idempotencyKey);
        if (!actorId.equals(input.requesterId())) {
            // Otherwise bob could file a request as alice and then approve it himself,
            // getting around the separation of duties constraint.
            throw new ResponseStatusException(FORBIDDEN, "requesterId must be the authenticated user");
        }
        var existing = requests.findByIdempotencyKey(key);
        if (existing.isPresent()) {
            return replay(existing.get(), input);
        }
        if (!knownSystems.contains(input.targetSystem())) {
            throw new ResponseStatusException(BAD_REQUEST, "Unknown targetSystem. Known: " + knownSystems);
        }
        try {
            // One transaction: the request and its audit entry are saved together or not at all.
            return tx.execute(status -> {
                AccessRequest saved = requests.saveAndFlush(new AccessRequest(actorId, input.targetSystem(),
                        input.roleRequested(), input.justification(), key, clock.instant()));
                audit.record(actorId, REQUEST_CREATED, ENTITY, saved.getId(),
                        input.roleRequested() + " on " + input.targetSystem() + ": " + input.justification());
                return new CreateResult(saved, true);
            });
        } catch (DataIntegrityViolationException e) {
            // Mitigate a possible race condition: two identical deliveries can both pass the lookup above
            // at the same time.
            // The unique constraint on idempotency_key will only let one insert win; the database is the
            // final referee. This loser is caught OUTSIDE its rolled-back transaction, loads the
            // winner's row and answers like a normal replay, so the client never sees an error. (Silent fail)
            // I wouldn't consider it a critical error since the DB is preserved. Only a network issue that doesn't
            // affect the workflow in itself.
            AccessRequest winner = requests.findByIdempotencyKey(key).orElseThrow(() -> e);
            return replay(winner, input);
        }
    }

    /**
     * Scenario: The same key has been seen before. This yields two very different situations:
     *
     * 1. Same key + SAME body => a genuine retry (the lost-reply scenario described above).
     *    -> returns 200 OK with the ORIGINAL request. Nothing is written, no new work is done.
     *
     * 2. Same key + DIFFERENT body => not a retry. It's a different request that reused a key either by
     *    mistake, or from a malicious attack. If we quietly returned the original, alice's app would believe her
     *    new request (for example ADMIN on payments-ledger) was filed when it never was, and would wait for
     *    an approval that will never come. So we fail loudly instead:
     *    -> returns 422 Unprocessable Content: "this key belongs to another request, generate a new one".
     *
     * In short : - same key + same body => request retry, handled silently.
     *            - same key + different body => mistake or attack, reported loudly.
     *
     * This is how Stripe's payments API works: "The idempotency layer compares incoming parameters
     * to those of the original request and errors if they're not the same to prevent accidental misuse."
     *   <a href="https://docs.stripe.com/api/idempotent_requests">See documentation</a>
     *
     * The IETF draft standard for the Idempotency-Key header names the status code too: a key reused with
     * a different payload SHOULD get 422 (and a missing key should get 400).
     *   <a href="https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/">See documentation</a>
     */
    private CreateResult replay(AccessRequest original, NewAccessRequest input) {
        boolean samePayload = original.getRequesterId().equals(input.requesterId())
                && original.getTargetSystem().equals(input.targetSystem())
                && original.getRoleRequested().equals(input.roleRequested())
                && original.getJustification().equals(input.justification());
        if (!samePayload) {
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY,
                    "Idempotency-Key was already used for a different request");
        }
        return new CreateResult(original, false);
    }

    /** Keys must be UUIDs. Normalised (lower case) so "ABC..." and "abc..." count as the same key. */
    private static String canonicalKey(String key) {
        try {
            if (key != null && key.length() == 36) {
                return UUID.fromString(key).toString();
            }
        } catch (IllegalArgumentException ignored) {
            // falls through to the 400 status code below
        }
        throw new ResponseStatusException(BAD_REQUEST, "Idempotency-Key must be a UUID");
    }

    /**
     * Approves a pending request and provisions exactly one entitlement.
     * Safe to deliver more than once.
     * Two layers of defence:
     *  1. The row lock: a second delivery waits for the first to commit, then sees APPROVED and does
     *     nothing. Duplicates become a clean, ordered no-op instead of a crash.
     *  2. The unique constraint on entitlement.request_id: if the lock were ever bypassed, the database
     *     still refuses a second entitlement.
     * A duplicate gets 200 with the current state, not an error: the sender did nothing wrong.
     */
    public AccessRequest approve(Long id, String approverId) {
        return tx.execute(status -> {
            AccessRequest request = lock(id);
            enforceSeparationOfDuties(request, approverId, "approve");
            switch (request.getStatus()) {
                case PENDING -> {
                    request.decide(AccessRequestStatus.APPROVED, approverId, clock.instant());
                    Entitlement entitlement = entitlements.save(new Entitlement(request.getId(),
                            request.getRequesterId(), request.getTargetSystem(), request.getRoleRequested(),
                            clock.instant()));
                    audit.record(approverId, APPROVED, ENTITY, id,
                            "Approved request from " + request.getRequesterId() + ": " + request.getJustification());
                    audit.record(approverId, PROVISIONED, ENTITLEMENT_ENTITY, entitlement.getId(),
                            request.getRoleRequested() + " on " + request.getTargetSystem()
                                    + " for " + request.getRequesterId());
                }
                case REJECTED -> throw new ResponseStatusException(CONFLICT, "Request was already rejected");
                // Already approved, maybe revoked since. A late duplicate must never re-grant a removed access.
                case APPROVED, REVOKE_PENDING, REVOKED -> {
                }
            }
            return request;
        });
    }

    /** Rejects a pending request. Rejecting twice is a no-op; rejecting an approved request is a conflict. */
    public AccessRequest reject(Long id, String approverId, String reason) {
        return tx.execute(status -> {
            AccessRequest request = lock(id);
            enforceSeparationOfDuties(request, approverId, "reject");
            switch (request.getStatus()) {
                case PENDING -> {
                    request.decide(AccessRequestStatus.REJECTED, approverId, clock.instant());
                    audit.record(approverId, REJECTED, ENTITY, id, reason);
                }
                case REJECTED -> {
                }
                case APPROVED, REVOKE_PENDING, REVOKED ->
                        throw new ResponseStatusException(CONFLICT, "Request was already approved; revoke it instead");
            }
            return request;
        });
    }

    public AccessRequest get(Long id) {
        return requests.findById(id).orElseThrow(() -> notFound(id));
    }

    /**
     * One request, only if this viewer may see it.
     *
     * Someone else's request answers 404, exactly like a request that doesn't exist, even though
     * 403 ("it exists, but it isn't yours") would be more accurate. 403 would confirm that the id exists,
     * so anyone could probe ids one by one to learn which requests exist and how many there are.
     * 404 reveals nothing.
     *
     * OWASP, Insecure Direct Object Reference Prevention Cheat Sheet ("Fixing the code", Java and Spring Boot
     * example): "If the resource's existence is sensitive, use the scoped lookup and map both cases to the
     * same public response", such as a 404.
     *   <a href="https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html">See documentation</a>
     *
     * GitHub does the same: it "uses a 404 Not Found response instead of a 403 Forbidden response
     * to avoid confirming the existence of private repositories".
     *   <a href="https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api">See documentation</a>
     */
    public AccessRequest getVisibleTo(Long id, String viewer, boolean seesEveryone) {
        AccessRequest request = get(id);
        if (!seesEveryone && !request.getRequesterId().equals(viewer)) {
            throw notFound(id);
        }
        return request;
    }

    /** onlyRequester = null lists everyone's requests; otherwise only that requester's own. */
    public Page<AccessRequest> search(AccessRequestStatus status, String onlyRequester, Pageable pageable) {
        return requests.search(status, onlyRequester, pageable);
    }

    private AccessRequest lock(Long id) {
        return requests.findByIdForUpdate(id).orElseThrow(() -> notFound(id));
    }

    /**
     * Separation of duties: nobody decides their own request, whatever roles they hold.
     * Checked before anything is written, so a blocked attempt changes nothing and therefore writes
     * nothing to the audit log (the audit log records state changes).
     * The attempt itself is still a security signal, so it is logged as a security event.
     *
     * Where that WARN goes: this is where a SIEM such as splunk would collect security logs from the back-end and send alerts
     * the security team. One self-approval attempt can be a mistake, but the same user trying it on several
     * systems in a short window is a clear pattern worth an alert. For the scope of this project,
     * the alert only goes to the console.
     */
    private static void enforceSeparationOfDuties(AccessRequest request, String approverId, String decision) {
        if (request.getRequesterId().equals(approverId)) {
            SECURITY_EVENTS.warn("SoD violation attempt: {} tried to {} their own access request {}",
                    approverId, decision, request.getId());
            throw new ResponseStatusException(FORBIDDEN, "Separation of duties: you cannot " + decision + " your own request");
        }
    }

    private static ResponseStatusException notFound(Long id) {
        return new ResponseStatusException(NOT_FOUND, "No access request " + id);
    }
}
