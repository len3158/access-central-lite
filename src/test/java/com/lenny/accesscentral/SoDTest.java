package com.lenny.accesscentral;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

/**
 * Separation of duties: requester != approver.
 * Bob holds REQUESTER and APPROVER, so his roles would allow the approval: only the SoD rule stops him.
 */
@ExtendWith(OutputCaptureExtension.class)
class SoDTest extends ApiTestSupport {

    @Test
    void bobCannotApproveHisOwnRequestAndNothingIsWritten(CapturedOutput output) throws Exception {
        long id = createRequest("bob", "payments-ledger", "ADMIN");

        approve("bob", id).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.detail").value("Separation of duties: you cannot approve your own request"));

        assertThat(requestStatus(id)).isEqualTo("PENDING");
        assertThat(entitlementsFor(id)).isZero();
        assertThat(auditTrail(id)).as("a blocked attempt changes nothing, so it adds no audit entry")
                .containsExactly("REQUEST_CREATED");
        assertThat(output).as("but the attempt is logged as a security event")
                .contains("SoD violation attempt: bob tried to approve their own access request " + id);
    }

    @Test
    void bobCannotRejectHisOwnRequestEither(CapturedOutput output) throws Exception {
        long id = createRequest("bob", "payments-ledger", "ADMIN");

        reject("bob", id, "changed my mind").andExpect(status().isForbidden())
                .andExpect(jsonPath("$.detail").value("Separation of duties: you cannot reject your own request"));

        assertThat(requestStatus(id)).isEqualTo("PENDING");
        assertThat(auditTrail(id)).containsExactly("REQUEST_CREATED");
        assertThat(output).contains("SoD violation attempt: bob tried to reject their own access request " + id);
    }

    @Test
    void bobCanApproveSomeoneElseRequest() throws Exception {
        long id = createRequest("alice", "payments-ledger", "READ_ONLY");

        approve("bob", id).andExpect(status().isOk());

        assertThat(requestStatus(id)).isEqualTo("APPROVED");
    }
}
