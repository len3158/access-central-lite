package com.lenny.accesscentral;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;

/** Outside a demo the break switch for the simulated downstream failure
 *  switch must not exist at all, even for an approver. */
@TestPropertySource(properties = "access.demo.fail-toggle-enabled=false")
class DemoSwitchDisabledTest extends ApiTestSupport {

    @Test
    void switchDoesNotExistWhenDisabled() throws Exception {
        mvc.perform(post("/api/admin/downstream/fail-toggle").with(httpBasic("bob", PASSWORD))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"fail\":true}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void readingTheSwitchIs404TooWhenDisabled() throws Exception {
        mvc.perform(get("/api/admin/downstream/fail-toggle").with(httpBasic("bob", PASSWORD)))
                .andExpect(status().isNotFound());
    }
}
