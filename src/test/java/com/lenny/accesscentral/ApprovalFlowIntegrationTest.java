package com.lenny.accesscentral;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;

/** Approve and reject, including duplicate approval events. */
class ApprovalFlowIntegrationTest extends ApiTestSupport {

    @Test
    void approvalProvisionsOneActiveEntitlementAndAuditsEveryChange() throws Exception {
        long id = createRequest("alice", "payments-ledger", "READ_ONLY");

        approve("bob", id)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("APPROVED"))
                .andExpect(jsonPath("$.decidedBy").value("bob"))
                .andExpect(jsonPath("$.entitlement.status").value("ACTIVE"));

        assertThat(entitlementsFor(id)).isEqualTo(1);
        assertThat(auditTrail(id)).containsExactly("REQUEST_CREATED", "APPROVED", "PROVISIONED");
    }

    @Test
    void rejectionRecordsTheReasonAndGrantsNothing() throws Exception {
        long id = createRequest("alice", "payments-ledger", "ADMIN");

        reject("bob", id, "ADMIN is not needed for month-end")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REJECTED"))
                .andExpect(jsonPath("$.entitlement").doesNotExist());

        assertThat(entitlementsFor(id)).isZero();
        assertThat(auditTrail(id)).containsExactly("REQUEST_CREATED", "REJECTED");
        assertThat(jdbc.queryForObject(
                "select details from audit_log where action = 'REJECTED' and entity_id = ?", String.class, id))
                .isEqualTo("ADMIN is not needed for month-end");
    }

    @Test
    void duplicateApprovalIsAHarmlessNoOp() throws Exception {
        long id = createRequest("alice", "payments-ledger", "READ_ONLY");

        approve("bob", id).andExpect(status().isOk());
        approve("bob", id).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));

        assertThat(entitlementsFor(id)).isEqualTo(1);
        assertThat(auditTrail(id)).containsExactly("REQUEST_CREATED", "APPROVED", "PROVISIONED");
    }

    @Test
    void parallelDuplicateApprovalsProvisionExactlyOnce() throws Exception {
        long id = createRequest("alice", "trade-reporting", "READ_ONLY");
        int deliveries = 8;
        var startTogether = new CountDownLatch(1);

        List<Future<Integer>> futures = new ArrayList<>();
        try (var pool = Executors.newFixedThreadPool(deliveries)) {
            for (int i = 0; i < deliveries; i++) {
                futures.add(pool.submit((Callable<Integer>) () -> {
                    startTogether.await(); // release all threads at the same instant
                    return approve("bob", id).andReturn().getResponse().getStatus();
                }));
            }
            startTogether.countDown();

            List<Integer> statuses = new ArrayList<>();
            for (var f : futures) {
                statuses.add(f.get());
            }
            assertThat(statuses).as("every delivery succeeds; duplicates are no-ops, not errors").containsOnly(200);
        }
        assertThat(entitlementsFor(id)).isEqualTo(1);
        assertThat(auditTrail(id)).containsExactly("REQUEST_CREATED", "APPROVED", "PROVISIONED");
    }

    @Test
    void cannotApproveARejectedRequest() throws Exception {
        long id = createRequest("alice", "payments-ledger", "ADMIN");
        reject("bob", id, "no").andExpect(status().isOk());

        approve("bob", id).andExpect(status().isConflict());

        assertThat(entitlementsFor(id)).isZero();
    }

    @Test
    void cannotRejectAnApprovedRequest() throws Exception {
        long id = createRequest("alice", "payments-ledger", "READ_ONLY");
        approve("bob", id).andExpect(status().isOk());

        reject("bob", id, "too late").andExpect(status().isConflict());

        assertThat(requestStatus(id)).isEqualTo("APPROVED");
    }

    @Test
    void rejectingTwiceIsANoOp() throws Exception {
        long id = createRequest("alice", "payments-ledger", "ADMIN");

        reject("bob", id, "no").andExpect(status().isOk());
        reject("bob", id, "still no").andExpect(status().isOk());

        assertThat(auditTrail(id)).containsExactly("REQUEST_CREATED", "REJECTED");
    }

    @Test
    void unknownRequestIs404() throws Exception {
        approve("bob", 999_999).andExpect(status().isNotFound());
    }

    @Test
    void seededExampleIsApprovedAndAudited() {
        Long id = jdbc.queryForObject("select id from access_request where idempotency_key = ?", Long.class,
                "00000000-0000-0000-0000-000000000001");

        assertThat(requestStatus(id)).isEqualTo("APPROVED");
        assertThat(entitlementsFor(id)).isEqualTo(1);
        assertThat(auditTrail(id)).containsExactly("REQUEST_CREATED", "APPROVED", "PROVISIONED");
    }
}
