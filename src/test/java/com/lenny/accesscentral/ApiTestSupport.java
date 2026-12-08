package com.lenny.accesscentral;

import static com.lenny.accesscentral.access.AccessRequestController.IDEMPOTENCY_KEY_HEADER;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/**
 * Shared setup for API tests: real HTTP Basic logins against the users table, and small helpers
 * to read the database directly so tests check what was actually stored, not just the response.
 * Not @Transactional: every test creates its own fresh requests, so tests can't collide.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestClock.Config.class)
abstract class ApiTestSupport {

    static final String PASSWORD = "demo-password";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;

    /** Creates a request as {@code user} for themselves and returns its id. */
    long createRequest(String user, String system, String role) throws Exception {
        String json = """
                {"requesterId":"%s","targetSystem":"%s","roleRequested":"%s","justification":"needed for testing"}
                """.formatted(user, system, role);
        String body = mvc.perform(post("/api/access-requests")
                        .with(httpBasic(user, PASSWORD))
                        .header(IDEMPOTENCY_KEY_HEADER, UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    ResultActions approve(String user, long requestId) throws Exception {
        return mvc.perform(post("/api/access-requests/{id}/approve", requestId).with(httpBasic(user, PASSWORD)));
    }

    ResultActions reject(String user, long requestId, String reason) throws Exception {
        return mvc.perform(post("/api/access-requests/{id}/reject", requestId)
                .with(httpBasic(user, PASSWORD))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"reason\":\"%s\"}".formatted(reason)));
    }

    static final String DEMO_SWITCH = "/api/admin/downstream/fail-toggle";

    /** Flips the demo switch that makes the simulated downstream system fail (or work again). */
    ResultActions setDownstreamFailing(String user, boolean fail) throws Exception {
        return mvc.perform(post(DEMO_SWITCH).with(httpBasic(user, PASSWORD))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"fail\":%s}".formatted(fail)));
    }

    ResultActions readDownstreamSwitch(String user) throws Exception {
        return mvc.perform(get(DEMO_SWITCH).with(httpBasic(user, PASSWORD)));
    }

    ResultActions revoke(String user, long requestId) throws Exception {
        return mvc.perform(post("/api/access-requests/{id}/revoke", requestId).with(httpBasic(user, PASSWORD)));
    }

    String requestStatus(long requestId) {
        return jdbc.queryForObject("select status from access_request where id = ?", String.class, requestId);
    }

    int entitlementsFor(long requestId) {
        return jdbc.queryForObject("select count(*) from entitlement where request_id = ?", Integer.class, requestId);
    }

    /** Every audit action for a request is logged along with its entitlement. First In Last Out. */
    List<String> auditTrail(long requestId) {
        return jdbc.queryForList("""
                select action from audit_log
                where (entity_type = 'ACCESS_REQUEST' and entity_id = ?)
                   or (entity_type = 'ENTITLEMENT' and entity_id in (select id from entitlement where request_id = ?))
                order by id
                """, String.class, requestId, requestId);
    }
}
