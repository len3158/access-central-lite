package com.lenny.accesscentral;

import static com.lenny.accesscentral.access.AccessRequestController.IDEMPOTENCY_KEY_HEADER;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * The same Idempotency-Key creates exactly one request.
 * Real HTTP Basic logins against the users table (password "demo-password"). Use secrets if you want to use this in
 * a production environment of course.
 * Not @Transactional: every test uses a fresh random key, so tests can't collide.
 */
@SpringBootTest
@AutoConfigureMockMvc
class IdempotencyTest {

    private static final String PASSWORD = "demo-password";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;

    private static String body(String requester, String system, String role) {
        return """
                {"requesterId":"%s","targetSystem":"%s","roleRequested":"%s","justification":"month-end reporting"}
                """.formatted(requester, system, role);
    }

    private static MockHttpServletRequestBuilder create(String user, String key, String json) {
        return post("/api/access-requests")
                .with(httpBasic(user, PASSWORD))
                .header(IDEMPOTENCY_KEY_HEADER, key)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json);
    }

    private int requestsWithKey(String key) {
        return jdbc.queryForObject("select count(*) from access_request where idempotency_key = ?", Integer.class, key);
    }

    private int createdAuditEntries(long requestId) {
        return jdbc.queryForObject("select count(*) from audit_log where action = 'REQUEST_CREATED' and entity_id = ?",
                Integer.class, requestId);
    }

    private static long id(MvcResult result) throws Exception {
        return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
    }

    @Test
    void firstCallCreatesTheRequestAndAuditsIt() throws Exception {
        var key = UUID.randomUUID().toString();

        var result = mvc.perform(create("alice", key, body("alice", "trade-reporting", "READ_ONLY")))
                .andExpect(status().isCreated())
                .andExpect(header().exists("Location"))
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andExpect(jsonPath("$.requesterId").value("alice"))
                .andReturn();

        assertThat(createdAuditEntries(id(result))).isEqualTo(1);
    }

    @Test
    void retryWithSameKeyAndSameBodyReturnsTheOriginalAndWritesNothing() throws Exception {
        var key = UUID.randomUUID().toString();
        var json = body("alice", "trade-reporting", "READ_ONLY");

        long first = id(mvc.perform(create("alice", key, json)).andExpect(status().isCreated()).andReturn());
        long retry = id(mvc.perform(create("alice", key, json)).andExpect(status().isOk()).andReturn());

        assertThat(retry).isEqualTo(first);
        assertThat(requestsWithKey(key)).isEqualTo(1);
        assertThat(createdAuditEntries(first)).as("a replay is not a state change, so no new audit entry").isEqualTo(1);
    }

    @Test
    void sameKeyWithDifferentBodyIsRejectedWith422() throws Exception {
        var key = UUID.randomUUID().toString();
        mvc.perform(create("alice", key, body("alice", "trade-reporting", "READ_ONLY"))).andExpect(status().isCreated());

        mvc.perform(create("alice", key, body("alice", "payments-ledger", "ADMIN")))
                .andExpect(status().isUnprocessableContent());

        assertThat(requestsWithKey(key)).isEqualTo(1);
    }

    @Test
    void cannotFileARequestAsSomeoneElse() throws Exception {
        var key = UUID.randomUUID().toString();

        mvc.perform(create("bob", key, body("alice", "trade-reporting", "READ_ONLY")))
                .andExpect(status().isForbidden());

        assertThat(requestsWithKey(key)).isZero();
    }

    @Test
    void keyMustBeAUuid() throws Exception {
        mvc.perform(create("alice", "not-a-uuid", body("alice", "trade-reporting", "READ_ONLY")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void keyIsRequired() throws Exception {
        mvc.perform(post("/api/access-requests")
                        .with(httpBasic("alice", PASSWORD))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("alice", "trade-reporting", "READ_ONLY")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void unknownTargetSystemIsRejected() throws Exception {
        var key = UUID.randomUUID().toString();

        mvc.perform(create("alice", key, body("alice", "nuclear-launch-codes", "ADMIN")))
                .andExpect(status().isBadRequest());

        assertThat(requestsWithKey(key)).isZero();
    }

    @Test
    void wrongPasswordIsRejectedBeforeAnythingRuns() throws Exception {
        mvc.perform(post("/api/access-requests")
                        .with(httpBasic("alice", "wrong-password"))
                        .header(IDEMPOTENCY_KEY_HEADER, UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("alice", "trade-reporting", "READ_ONLY")))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void parallelDuplicateDeliveriesCreateExactlyOneRequest() throws Exception {
        var key = UUID.randomUUID().toString();
        var json = body("alice", "trade-reporting", "READ_ONLY");
        int deliveries = 8;
        var startTogether = new CountDownLatch(1);

        List<Future<MvcResult>> futures = new ArrayList<>();
        try (var pool = Executors.newFixedThreadPool(deliveries)) {
            for (int i = 0; i < deliveries; i++) {
                futures.add(pool.submit((Callable<MvcResult>) () -> {
                    startTogether.await(); // release all threads at the same instant
                    return mvc.perform(create("alice", key, json)).andReturn();
                }));
            }
            startTogether.countDown();

            List<Integer> statuses = new ArrayList<>();
            List<Long> ids = new ArrayList<>();
            for (var f : futures) {
                MvcResult r = f.get();
                statuses.add(r.getResponse().getStatus());
                ids.add(id(r));
            }

            assertThat(statuses).as("one winner, everyone else gets a replay").containsOnly(201, 200);
            assertThat(statuses).filteredOn(s -> s == 201).hasSize(1);
            assertThat(ids).as("every delivery sees the same request").containsOnly(ids.getFirst());
        }
        assertThat(requestsWithKey(key)).isEqualTo(1);
        assertThat(createdAuditEntries(jdbc.queryForObject(
                "select id from access_request where idempotency_key = ?", Long.class, key))).isEqualTo(1);
    }
}
