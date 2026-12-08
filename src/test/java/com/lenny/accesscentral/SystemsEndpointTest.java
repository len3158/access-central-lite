package com.lenny.accesscentral;

import static org.hamcrest.Matchers.contains;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;

/** GET /api/systems: the configured target systems, sorted. Any logged-in user; no login = 401. */
class SystemsEndpointTest extends ApiTestSupport {

    @Test
    void listsTheConfiguredSystemsSorted() throws Exception {
        mvc.perform(get("/api/systems").with(httpBasic("alice", PASSWORD)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", contains("payments-ledger", "trade-reporting")));
    }

    @Test
    void noLoginIs401() throws Exception {
        mvc.perform(get("/api/systems")).andExpect(status().isUnauthorized());
    }
}
