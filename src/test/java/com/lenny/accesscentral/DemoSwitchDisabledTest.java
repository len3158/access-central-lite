package com.lenny.accesscentral;

import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** Outside a demo the break switch for the simulated downstream failure
 *  switch must not exist at all, even for an approver. */
@TestPropertySource(properties = "access.demo.fail-toggle-enabled=false")
class DemoSwitchDisabledTest extends ApiTestSupport {

    @Test
    void switchDoesNotExistWhenDisabled() throws Exception {
        setDownstreamFailing("bob", true).andExpect(status().isNotFound());
    }

    @Test
    void readingTheSwitchIs404TooWhenDisabled() throws Exception {
        readDownstreamSwitch("bob").andExpect(status().isNotFound());
    }
}
