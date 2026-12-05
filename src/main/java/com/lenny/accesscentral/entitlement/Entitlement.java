package com.lenny.accesscentral.entitlement;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/**
 * The access someone ACTUALLY HAS. Exactly one per approved request (unique request_id in the schema).
 * Retry columns (attempts, next attempt, last error, escalation) arrive in V2 at step 6.
 */
@Entity
@Table(name = "entitlement")
public class Entitlement {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Long requestId;
    private String userId;
    private String targetSystem;
    @Column(name = "role_name")
    private String role;
    @Enumerated(EnumType.STRING)
    private EntitlementStatus status;
    private Instant provisionedAt;
    private Instant revokeRequestedAt;
    private Instant revokedAt;

    /** Required by JPA only. */
    protected Entitlement() {
    }

    public Entitlement(Long requestId, String userId, String targetSystem, String role, Instant provisionedAt) {
        this.requestId = requestId;
        this.userId = userId;
        this.targetSystem = targetSystem;
        this.role = role;
        this.provisionedAt = provisionedAt;
        this.status = EntitlementStatus.ACTIVE;
    }

    void markRevokePending(Instant at) {
        this.status = EntitlementStatus.REVOKE_PENDING;
        this.revokeRequestedAt = at;
    }

    void markRevoked(Instant at) {
        this.status = EntitlementStatus.REVOKED;
        this.revokedAt = at;
    }

    public Long getId() { return id; }
    public Long getRequestId() { return requestId; }
    public String getUserId() { return userId; }
    public String getTargetSystem() { return targetSystem; }
    public String getRole() { return role; }
    public EntitlementStatus getStatus() { return status; }
    public Instant getProvisionedAt() { return provisionedAt; }
    public Instant getRevokeRequestedAt() { return revokeRequestedAt; }
    public Instant getRevokedAt() { return revokedAt; }
}
