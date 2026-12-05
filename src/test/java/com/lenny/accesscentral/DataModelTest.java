package com.lenny.accesscentral;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.lenny.accesscentral.access.AccessRequest;
import com.lenny.accesscentral.access.AccessRequestRepository;
import com.lenny.accesscentral.audit.AuditAction;
import com.lenny.accesscentral.audit.AuditLogEntry;
import com.lenny.accesscentral.audit.AuditLogRepository;
import com.lenny.accesscentral.audit.AuditService;
import com.lenny.accesscentral.entitlement.Entitlement;
import com.lenny.accesscentral.entitlement.EntitlementRepository;
import com.lenny.accesscentral.entitlement.EntitlementStatus;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

/**
 * Step 2: the schema itself enforces the rules, not just the Java code.
 * Each test runs in a transaction that is rolled back, so tests don't see each other's rows.
 */
@SpringBootTest
@Transactional
class DataModelTest {

    @Autowired AccessRequestRepository requests;
    @Autowired EntitlementRepository entitlements;
    @Autowired AuditLogRepository auditLog;
    @Autowired AuditService audit;
    @Autowired JdbcTemplate jdbc;

    private static AccessRequest request(String requester, String idempotencyKey) {
        return new AccessRequest(requester, "trade-reporting", "READ_ONLY", "month-end reporting",
                idempotencyKey, Instant.now());
    }

    @Test
    void seededDirectoryHasThreeUsersAndBobHoldsTwoRoles() {
        assertThat(jdbc.queryForList("select username from users order by username", String.class))
                .containsExactly("alice", "bob", "carol");
        assertThat(jdbc.queryForList("select authority from authorities where username = 'bob'", String.class))
                .containsExactlyInAnyOrder("ROLE_REQUESTER", "ROLE_APPROVER");
        assertThat(jdbc.queryForObject("select password from users where username = 'alice'", String.class))
                .as("passwords are stored as BCrypt hashes, never plain text")
                .startsWith("{bcrypt}$2a$");
    }

    @Test
    void requestAndEntitlementRoundTrip() {
        var saved = requests.saveAndFlush(request("alice", UUID.randomUUID().toString()));
        var grant = entitlements.saveAndFlush(
                new Entitlement(saved.getId(), "alice", "trade-reporting", "READ_ONLY", Instant.now()));

        assertThat(entitlements.findByRequestId(saved.getId())).get()
                .extracting(Entitlement::getStatus).isEqualTo(EntitlementStatus.ACTIVE);
        assertThat(grant.getId()).isNotNull();
    }

    @Test
    void unknownUserCannotBeTheRequester() {
        assertThatThrownBy(() -> requests.saveAndFlush(request("mallory", UUID.randomUUID().toString())))
                .as("requester_id must point to a user in the directory")
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void sameIdempotencyKeyCannotCreateTwoRequests() {
        var key = UUID.randomUUID().toString();
        requests.saveAndFlush(request("alice", key));

        assertThatThrownBy(() -> requests.saveAndFlush(request("alice", key)))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void oneRequestCannotProvisionTwoEntitlements() {
        var saved = requests.saveAndFlush(request("alice", UUID.randomUUID().toString()));
        entitlements.saveAndFlush(new Entitlement(saved.getId(), "alice", "trade-reporting", "READ_ONLY", Instant.now()));

        assertThatThrownBy(() -> entitlements.saveAndFlush(
                new Entitlement(saved.getId(), "alice", "trade-reporting", "READ_ONLY", Instant.now())))
                .as("second line of defence for a duplicate approval (interview Q6)")
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void auditLogAcceptsAnyActorEvenWithoutAUserRow() {
        // No foreign key on purpose: log history must survive anything that happens to a user row.
        var entry = audit.record("system", AuditAction.RECONCILIATION_FLAGGED,
                "Entitlement", 42L, "audit rows don't depend on the users table");

        assertThat(entry.getId()).isNotNull();
        assertThat(auditLog.findAllByOrderByIdAsc()).extracting(AuditLogEntry::getActorId).contains("system");
    }
}
