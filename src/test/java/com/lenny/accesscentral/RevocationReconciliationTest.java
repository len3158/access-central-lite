package com.lenny.accesscentral;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.lenny.accesscentral.entitlement.FailingDownstreamAdapter;
import com.lenny.accesscentral.entitlement.RevocationService;
import com.lenny.accesscentral.reconciliation.ReconciliationJob;
import com.lenny.accesscentral.reconciliation.ScheduledTasks;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ApplicationContext;
import org.springframework.http.MediaType;

/**
 * A failed downstream revoke never silently drops the entitlement: it stays REVOKE_PENDING, is retried
 * with backoff (3s, then 6s, 3 attempts in total), and is then escalated by reconciliation.
 *
 * The downstream outage is simulated by flipping the stub to failing directly in code.
 * The background timers are off in tests; the retry and reconciliation jobs are called directly,
 * and the test clock is moved forward instead of sleeping.
 */
@ExtendWith(OutputCaptureExtension.class)
class RevocationReconciliationTest extends ApiTestSupport {

    @Autowired FailingDownstreamAdapter downstream;
    @Autowired RevocationService revocations;
    @Autowired ReconciliationJob reconciliation;
    @Autowired TestClock clock;

    @AfterEach
    void downstreamBackUp() {
        downstream.setFailing(false);
    }

    /** alice's request, approved by bob: one ACTIVE entitlement. */
    private long approvedRequest() throws Exception {
        long id = createRequest("alice", "payments-ledger", "READ_ONLY");
        approve("bob", id).andExpect(status().isOk());
        return id;
    }

    private Map<String, Object> entitlement(long requestId) {
        return jdbc.queryForMap("select * from entitlement where request_id = ?", requestId);
    }

    private int attempts(long requestId) {
        return ((Number) entitlement(requestId).get("REVOKE_ATTEMPTS")).intValue();
    }

    /** Revoke fails 3 times in a row: the first call, then two retries after 3s and 6s. */
    private long exhaustedRevocation() throws Exception {
        long id = approvedRequest();
        downstream.setFailing(true);
        revoke("bob", id).andExpect(status().isAccepted());
        clock.advance(Duration.ofSeconds(3));
        revocations.retryDue();
        clock.advance(Duration.ofSeconds(6));
        revocations.retryDue();
        return id;
    }

    @Test
    void backgroundTimersAreOffInTests(@Autowired ApplicationContext context) {
        // Otherwise a real timer could retry an entitlement in the middle of a test and make results timing-dependent.
        assertThat(context.getBeanNamesForType(ScheduledTasks.class)).isEmpty();
    }

    // --- the happy path -------------------------------------------------------------------------

    @Test
    void revokeConfirmedByDownstreamIsRevokedImmediately() throws Exception {
        long id = approvedRequest();

        revoke("bob", id)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REVOKED"))
                .andExpect(jsonPath("$.entitlement.status").value("REVOKED"))
                .andExpect(jsonPath("$.entitlement.revokedAt").exists());

        assertThat(auditTrail(id)).containsExactly(
                "REQUEST_CREATED", "APPROVED", "PROVISIONED", "REVOKE_REQUESTED", "REVOKE_COMPLETED");
    }

    // --- failure, retry, escalation ----------------------------------------------------------------

    @Test
    void failedRevokeStaysPendingAndSchedulesARetry() throws Exception {
        long id = approvedRequest();
        downstream.setFailing(true);
        Instant before = clock.instant();

        revoke("bob", id)
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("REVOKE_PENDING"))
                .andExpect(jsonPath("$.entitlement.status").value("REVOKE_PENDING"));

        Map<String, Object> e = entitlement(id);
        assertThat(attempts(id)).isEqualTo(1);
        assertThat((String) e.get("LAST_ERROR")).contains("simulated outage");
        Instant nextAttempt = ((java.time.OffsetDateTime) e.get("NEXT_ATTEMPT_AT")).toInstant();
        assertThat(nextAttempt).as("first retry ~3s later")
                .isAfter(before.plusSeconds(2)).isBefore(before.plusSeconds(5));
        assertThat(auditTrail(id)).endsWith("REVOKE_REQUESTED", "REVOKE_FAILED");
    }

    @Test
    void retryWaitsForTheBackoffThenSucceedsOnceDownstreamRecovers() throws Exception {
        long id = approvedRequest();
        downstream.setFailing(true);
        revoke("bob", id).andExpect(status().isAccepted());
        downstream.setFailing(false);

        revocations.retryDue();
        assertThat(attempts(id)).as("not due yet: the 3s backoff hasn't passed").isEqualTo(1);
        assertThat(requestStatus(id)).isEqualTo("REVOKE_PENDING");

        clock.advance(Duration.ofSeconds(3));
        revocations.retryDue();

        assertThat(requestStatus(id)).isEqualTo("REVOKED");
        assertThat(auditTrail(id)).endsWith("REVOKE_REQUESTED", "REVOKE_FAILED", "REVOKE_RETRIED", "REVOKE_COMPLETED");
        assertThat(jdbc.queryForList(
                "select actor_id from audit_log where action = 'REVOKE_RETRIED' and entity_id = ?",
                String.class, entitlement(id).get("ID")))
                .containsExactly(RevocationService.RETRY_ACTOR);
    }

    @Test
    void threeFailuresStopTheRetriesAndReconciliationEscalatesOnce(CapturedOutput output) throws Exception {
        long id = exhaustedRevocation();
        long entitlementId = ((Number) entitlement(id).get("ID")).longValue();

        assertThat(attempts(id)).isEqualTo(3);
        assertThat(entitlement(id).get("NEXT_ATTEMPT_AT")).as("no automatic retry left").isNull();
        clock.advance(Duration.ofMinutes(1));
        revocations.retryDue();
        assertThat(attempts(id)).as("retries really stopped at 3").isEqualTo(3);

        reconciliation.run();
        reconciliation.run(); // a second run must not flag it again

        assertThat(auditTrail(id)).containsExactly(
                "REQUEST_CREATED", "APPROVED", "PROVISIONED",
                "REVOKE_REQUESTED", "REVOKE_FAILED",
                "REVOKE_RETRIED", "REVOKE_FAILED",
                "REVOKE_RETRIED", "REVOKE_FAILED",
                "RECONCILIATION_FLAGGED", "ESCALATED");
        assertThat(output).contains("ESCALATED entitlement " + entitlementId + ": alice may still have READ_ONLY on payments-ledger");

        String pending = mvc.perform(get("/api/reconciliation/pending").with(httpBasic("bob", PASSWORD)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        List<Boolean> escalated = JsonPath.read(pending, "$[?(@.entitlementId == " + entitlementId + ")].escalated");
        assertThat(escalated).containsExactly(true);
    }

    @Test
    void pendingTooLongIsEscalatedEvenWithAttemptsLeft() throws Exception {
        long id = approvedRequest();
        downstream.setFailing(true);
        revoke("bob", id).andExpect(status().isAccepted()); // 1 attempt, 2 left; the retries never run

        clock.advance(Duration.ofMinutes(16));
        reconciliation.run();

        assertThat(auditTrail(id)).endsWith("RECONCILIATION_FLAGGED", "ESCALATED");
        assertThat(jdbc.queryForObject(
                "select details from audit_log where action = 'RECONCILIATION_FLAGGED' and entity_id = ?",
                String.class, entitlement(id).get("ID")))
                .contains("Pending longer than");
        assertThat(entitlement(id).get("NEXT_ATTEMPT_AT")).as("escalation stops automatic retries").isNull();
    }

    @Test
    void manualRevokeAfterEscalationTriesOnceMore() throws Exception {
        long id = exhaustedRevocation();
        reconciliation.run();
        downstream.setFailing(false); // someone fixed the downstream system

        revoke("bob", id).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REVOKED"));

        assertThat(auditTrail(id)).endsWith("ESCALATED", "REVOKE_RETRIED", "REVOKE_COMPLETED");
        assertThat(jdbc.queryForObject(
                "select details from audit_log where action = 'REVOKE_RETRIED' and actor_id = 'bob' and entity_id = ?",
                String.class, entitlement(id).get("ID")))
                .isEqualTo("Manual retry after 3 attempts");
    }

    // --- idempotency and ordering --------------------------------------------------------------

    @Test
    void revokingTwiceIsANoOp() throws Exception {
        long id = approvedRequest();

        revoke("bob", id).andExpect(status().isOk());
        revoke("bob", id).andExpect(status().isOk());

        assertThat(auditTrail(id)).filteredOn("REVOKE_COMPLETED"::equals).hasSize(1);
    }

    @Test
    void revokingWhileARetryIsScheduledDoesNotStartASecondCall() throws Exception {
        long id = approvedRequest();
        downstream.setFailing(true);
        revoke("bob", id).andExpect(status().isAccepted());

        revoke("bob", id).andExpect(status().isAccepted());

        assertThat(attempts(id)).isEqualTo(1);
    }

    @Test
    void lateDuplicateApprovalAfterRevokeNeverReGrants() throws Exception {
        long id = approvedRequest();
        revoke("bob", id).andExpect(status().isOk());

        List<String> trailBefore = auditTrail(id);

        approve("bob", id).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REVOKED"));

        assertThat(entitlementsFor(id)).isEqualTo(1);
        assertThat(entitlement(id).get("STATUS")).isEqualTo("REVOKED");
        assertThat(auditTrail(id)).as("a no-op leaves no trace").isEqualTo(trailBefore);
    }

    @Test
    void lateDuplicateApprovalWhileRevokeIsPendingDoesNotCancelTheRevoke() throws Exception {
        long id = approvedRequest();
        downstream.setFailing(true);
        revoke("bob", id).andExpect(status().isAccepted());
        List<String> trailBefore = auditTrail(id);

        approve("bob", id).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REVOKE_PENDING"));

        assertThat(entitlementsFor(id)).isEqualTo(1);
        assertThat(entitlement(id).get("STATUS")).as("not flipped back to ACTIVE").isEqualTo("REVOKE_PENDING");
        assertThat(auditTrail(id)).as("a no-op leaves no trace").isEqualTo(trailBefore);

        downstream.setFailing(false);
        clock.advance(Duration.ofSeconds(3));
        revocations.retryDue();
        assertThat(requestStatus(id)).as("the revoke still completes").isEqualTo("REVOKED");
    }

    @Test
    void nothingToRevokeOnAnUnapprovedRequest() throws Exception {
        long id = createRequest("alice", "payments-ledger", "READ_ONLY");

        revoke("bob", id).andExpect(status().isConflict());
    }

    // --- who may revoke ---------------------------------------------------------------------------

    @Test
    void ownerMayGiveUpTheirOwnAccess() throws Exception {
        long id = approvedRequest();

        revoke("alice", id).andExpect(status().isOk());
    }

    @Test
    void auditorMayNotRevoke() throws Exception {
        long id = approvedRequest();

        revoke("carol", id).andExpect(status().isForbidden());

        assertThat(requestStatus(id)).isEqualTo("APPROVED");
    }

    @Test
    void someoneElsesRequestIs404ForARequester() throws Exception {
        long bobs = createRequest("bob", "payments-ledger", "READ_ONLY");

        revoke("alice", bobs).andExpect(status().isNotFound());
    }

    // --- the demo switch --------------------------------------------------------------------------

    @Test
    void demoSwitchIsForApproversOnly() throws Exception {
        mvc.perform(post("/api/admin/downstream/fail-toggle").with(httpBasic("alice", PASSWORD))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"fail\":true}"))
                .andExpect(status().isForbidden());

        mvc.perform(post("/api/admin/downstream/fail-toggle").with(httpBasic("bob", PASSWORD))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"fail\":true}"))
                .andExpect(status().isOk());

        long id = approvedRequest();
        revoke("bob", id).andExpect(status().isAccepted());
    }

    @Test
    void demoSwitchReportsItsPositionToApproversOnly() throws Exception {
        mvc.perform(get("/api/admin/downstream/fail-toggle").with(httpBasic("alice", PASSWORD)))
                .andExpect(status().isForbidden());

        mvc.perform(post("/api/admin/downstream/fail-toggle").with(httpBasic("bob", PASSWORD))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"fail\":true}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/admin/downstream/fail-toggle").with(httpBasic("bob", PASSWORD)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fail").value(true));

        mvc.perform(post("/api/admin/downstream/fail-toggle").with(httpBasic("bob", PASSWORD))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"fail\":false}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/admin/downstream/fail-toggle").with(httpBasic("bob", PASSWORD)))
                .andExpect(jsonPath("$.fail").value(false));
    }
}
