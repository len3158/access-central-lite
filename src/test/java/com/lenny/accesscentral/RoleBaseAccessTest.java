package com.lenny.accesscentral;

import static com.lenny.accesscentral.access.AccessRequestController.IDEMPOTENCY_KEY_HEADER;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.transaction.annotation.Transactional;

/**
 * Role-based access: requesters request, approvers decide, auditors read the audit log.
 * Wrong role = 403.
 * No login = 401.
 * Someone else's request / not found = 404.
 */
class RoleBaseAccessTest extends ApiTestSupport {

    // --- authentication -----------------------------------------------------------------------

    @Test
    void noLoginIs401() throws Exception {
        mvc.perform(get("/api/access-requests")).andExpect(status().isUnauthorized());
    }

    @Test
    @Transactional // rolls the extra user back, so the seeded directory stays at three users
    void disablingAUserBlocksTheirNextRequest() throws Exception {
        String leaver = "leaver";
        jdbc.update("insert into users (username, password, enabled) select ?, password, TRUE from users where username = 'alice'", leaver);
        jdbc.update("insert into authorities (username, authority) values (?, 'ROLE_REQUESTER')", leaver);
        mvc.perform(get("/api/access-requests").with(httpBasic(leaver, PASSWORD))).andExpect(status().isOk());

        // The employee leaves: disabled in the directory, never deleted.
        jdbc.update("update users set enabled = FALSE where username = ?", leaver);

        mvc.perform(get("/api/access-requests").with(httpBasic(leaver, PASSWORD))).andExpect(status().isUnauthorized());
    }

    // --- wrong role = 403 ---------------------------------------------------------------------

    @Test
    void auditorCannotCreateRequests() throws Exception {
        mvc.perform(post("/api/access-requests")
                        .with(httpBasic("carol", PASSWORD))
                        .header(IDEMPOTENCY_KEY_HEADER, UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"requesterId":"carol","targetSystem":"trade-reporting","roleRequested":"READ_ONLY","justification":"x"}
                                """))
                .andExpect(status().isForbidden());
    }

    @Test
    void requesterCannotApproveOrReject() throws Exception {
        long id = createRequest("bob", "payments-ledger", "READ_ONLY");

        approve("alice", id).andExpect(status().isForbidden());
        reject("alice", id, "no").andExpect(status().isForbidden());

        assertThat(requestStatus(id)).isEqualTo("PENDING");
    }

    @Test
    void auditorCannotApprove() throws Exception {
        long id = createRequest("alice", "payments-ledger", "READ_ONLY");

        approve("carol", id).andExpect(status().isForbidden());

        assertThat(requestStatus(id)).isEqualTo("PENDING");
    }

    @Test
    void onlyTheAuditorReadsTheAuditLog() throws Exception {
        mvc.perform(get("/api/audit-log").with(httpBasic("alice", PASSWORD))).andExpect(status().isForbidden());
        mvc.perform(get("/api/audit-log").with(httpBasic("bob", PASSWORD)))
                .andExpect(status().isForbidden()); // approvers don't review the record of their own actions
        mvc.perform(get("/api/audit-log").with(httpBasic("carol", PASSWORD))).andExpect(status().isOk());
    }

    @Test
    void endpointsNotListedAreDeniedByDefault() throws Exception {
        mvc.perform(get("/api/anything-else").with(httpBasic("bob", PASSWORD))).andExpect(status().isForbidden());
    }

    // --- who sees which requests --------------------------------------------------------------

    @Test
    void requesterSeesOnlyTheirOwnRequests() throws Exception {
        createRequest("alice", "trade-reporting", "READ_ONLY");
        createRequest("bob", "trade-reporting", "READ_ONLY");

        String body = mvc.perform(get("/api/access-requests?size=100").with(httpBasic("alice", PASSWORD)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        List<String> requesters = JsonPath.read(body, "$.content[*].requesterId");
        assertThat(requesters).isNotEmpty().containsOnly("alice");
        assertThat(((Number) JsonPath.read(body, "$.totalElements")).longValue())
                .isEqualTo(jdbc.queryForObject("select count(*) from access_request where requester_id = 'alice'", Long.class));
    }

    @Test
    void approversAndAuditorsSeeEveryonesRequests() throws Exception {
        long all = jdbc.queryForObject("select count(*) from access_request", Long.class);

        mvc.perform(get("/api/access-requests").with(httpBasic("bob", PASSWORD)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(all));
        mvc.perform(get("/api/access-requests").with(httpBasic("carol", PASSWORD)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(all));
    }

    @Test
    void statusFilterGivesTheApprovalQueue() throws Exception {
        createRequest("alice", "payments-ledger", "READ_ONLY");

        String body = mvc.perform(get("/api/access-requests?status=PENDING&size=100").with(httpBasic("bob", PASSWORD)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        List<String> statuses = JsonPath.read(body, "$.content[*].status");
        assertThat(statuses).isNotEmpty().containsOnly("PENDING");
    }

    @Test
    void someoneElsesRequestLooksExactlyLikeOneThatDoesNotExist() throws Exception {
        long bobs = createRequest("bob", "payments-ledger", "READ_ONLY");

        mvc.perform(get("/api/access-requests/{id}", bobs).with(httpBasic("alice", PASSWORD)))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/access-requests/{id}", 999_999).with(httpBasic("alice", PASSWORD)))
                .andExpect(status().isNotFound());

        mvc.perform(get("/api/access-requests/{id}", bobs).with(httpBasic("bob", PASSWORD))).andExpect(status().isOk());
        mvc.perform(get("/api/access-requests/{id}", bobs).with(httpBasic("carol", PASSWORD))).andExpect(status().isOk());
    }

    // --- the audit trail tells the whole story -------------------------------------------------

    @Test
    void auditorSeesWhoDidWhatInOrder() throws Exception {
        long id = createRequest("alice", "payments-ledger", "READ_ONLY");
        approve("bob", id).andExpect(status().isOk());
        long entitlementId = jdbc.queryForObject("select id from entitlement where request_id = ?", Long.class, id);

        List<Map<String, Object>> story = new ArrayList<>();
        for (Map<String, Object> e : readWholeAuditLogAsCarol()) {
            boolean aboutRequest = "ACCESS_REQUEST".equals(e.get("entityType")) && ((Number) e.get("entityId")).longValue() == id;
            boolean aboutEntitlement = "ENTITLEMENT".equals(e.get("entityType")) && ((Number) e.get("entityId")).longValue() == entitlementId;
            if (aboutRequest || aboutEntitlement) {
                story.add(e);
            }
        }

        assertThat(story).extracting(e -> e.get("action") + " by " + e.get("actorId"))
                .containsExactly("REQUEST_CREATED by alice", "APPROVED by bob", "PROVISIONED by bob");
        assertThat(story).allSatisfy(e -> assertThat(e.get("timestamp")).isNotNull());
    }

    private List<Map<String, Object>> readWholeAuditLogAsCarol() throws Exception {
        List<Map<String, Object>> all = new ArrayList<>();
        for (int page = 0; ; page++) {
            String body = mvc.perform(get("/api/audit-log?page={p}&size=200", page).with(httpBasic("carol", PASSWORD)))
                    .andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();
            List<Map<String, Object>> content = JsonPath.read(body, "$.content");
            if (content.isEmpty()) {
                return all;
            }
            all.addAll(content);
        }
    }
}
