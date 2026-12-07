package com.lenny.accesscentral;

import static org.hamcrest.Matchers.contains;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;

/**
 * GET /api/me: the logged-in user's name and roles, read from the authorities table.
 * Wrong password or no login = 401.
 */
class MeEndpointTest extends ApiTestSupport {

    @Test
    void requesterSeesOneRole() throws Exception {
        mvc.perform(get("/api/me").with(httpBasic("alice", PASSWORD)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("alice"))
                .andExpect(jsonPath("$.roles", contains("REQUESTER")));
    }

    @Test
    void approverSeesBothRolesSortedWithoutPrefix() throws Exception {
        mvc.perform(get("/api/me").with(httpBasic("bob", PASSWORD)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roles", contains("APPROVER", "REQUESTER")));
    }

    @Test
    void auditorSeesAuditorOnly() throws Exception {
        mvc.perform(get("/api/me").with(httpBasic("carol", PASSWORD)))
                .andExpect(jsonPath("$.roles", contains("AUDITOR")));
    }

    @Test
    void wrongPasswordIs401() throws Exception {
        mvc.perform(get("/api/me").with(httpBasic("alice", "wrong-password")))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void noLoginIs401() throws Exception {
        mvc.perform(get("/api/me")).andExpect(status().isUnauthorized());
    }

    /** A browser shows its own login popup when a 401 carries WWW-Authenticate; a script asking with this header gets none. */
    @Test
    void scriptedCallsGetA401WithoutTheBrowserLoginChallenge() throws Exception {
        mvc.perform(get("/api/me").header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().doesNotExist("WWW-Authenticate"));
    }

    /** Only GET is opened; anything else on the path stays denied. */
    @Test
    void otherMethodsStayDenied() throws Exception {
        mvc.perform(post("/api/me").with(httpBasic("bob", PASSWORD)))
                .andExpect(status().isForbidden());
    }
}
