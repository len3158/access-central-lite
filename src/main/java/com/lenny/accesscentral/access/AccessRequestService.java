package com.lenny.accesscentral.access;

import static com.lenny.accesscentral.audit.AuditAction.REQUEST_CREATED;
import static org.springframework.http.HttpStatus.BAD_REQUEST;
import static org.springframework.http.HttpStatus.FORBIDDEN;
import static org.springframework.http.HttpStatus.UNPROCESSABLE_ENTITY;

import com.lenny.accesscentral.audit.AuditService;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Clock;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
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

    private final AccessRequestRepository requests;
    private final AuditService audit;
    private final Clock clock;
    private final TransactionTemplate tx;
    private final Set<String> knownSystems;

    public AccessRequestService(AccessRequestRepository requests, AuditService audit, Clock clock,
                                PlatformTransactionManager txManager,
                                @Value("${access.systems}") Set<String> knownSystems) {
        this.requests = requests;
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
}
