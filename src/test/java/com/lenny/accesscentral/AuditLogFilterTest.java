package com.lenny.accesscentral;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The audit log's optional action filter: applied by the server, so it covers the whole log, not one page. */
class AuditLogFilterTest extends ApiTestSupport {

    @Test
    void filterKeepsOnlyTheNamedActionsAcrossTheWholeLog() throws Exception {
        long approved = createRequest("alice", "payments-ledger", "READ_ONLY");
        approve("bob", approved);
        long rejected = createRequest("alice", "trade-reporting", "READ_ONLY");
        reject("bob", rejected, "not needed");

        String body = mvc.perform(get("/api/audit-log?actions=APPROVED,REJECTED&size=200").with(httpBasic("carol", PASSWORD)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        List<String> actions = JsonPath.read(body, "$.content[*].action");
        assertThat(actions).contains("APPROVED", "REJECTED").containsOnly("APPROVED", "REJECTED");
        assertThat(((Number) JsonPath.read(body, "$.totalElements")).longValue()).isEqualTo(jdbc.queryForObject(
                "select count(*) from audit_log where action in ('APPROVED', 'REJECTED')", Long.class));
    }

    @Test
    void filteredEntriesStayOldestFirst() throws Exception {
        approve("bob", createRequest("alice", "payments-ledger", "READ_ONLY"));
        approve("bob", createRequest("alice", "trade-reporting", "READ_ONLY"));

        String body = mvc.perform(get("/api/audit-log?actions=APPROVED&size=200").with(httpBasic("carol", PASSWORD)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        List<Integer> ids = JsonPath.read(body, "$.content[*].id");
        assertThat(ids).hasSizeGreaterThanOrEqualTo(2).isSorted();
    }

    @Test
    void withoutAFilterTheWholeLogIsReturned() throws Exception {
        mvc.perform(get("/api/audit-log").with(httpBasic("carol", PASSWORD)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(jdbc.queryForObject("select count(*) from audit_log", Long.class)));
    }

    @Test
    void anUnknownActionIsABadRequest() throws Exception {
        mvc.perform(get("/api/audit-log?actions=DELETED").with(httpBasic("carol", PASSWORD)))
                .andExpect(status().isBadRequest());
    }

    @Test
    void filteringDoesNotOpenTheLogToOtherRoles() throws Exception {
        mvc.perform(get("/api/audit-log?actions=APPROVED").with(httpBasic("bob", PASSWORD)))
                .andExpect(status().isForbidden());
    }
}
