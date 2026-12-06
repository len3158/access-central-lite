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
    private int revokeAttempts;
    /** When the next revoke attempt is due. While a downstream call is in flight it is the claim lease. */
    private Instant nextAttemptAt;
    private String lastError;
    private Instant escalatedAt;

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

    /**
     * Counts one more attempt and holds it until leaseUntil, so no other worker starts the same call
     * meanwhile. If the app crashes mid-call, the lease runs out and the retry scheduler picks it up.
     */
    void claimAttempt(Instant leaseUntil) {
        this.revokeAttempts++;
        this.nextAttemptAt = leaseUntil;
    }

    void markRevoked(Instant at) {
        this.status = EntitlementStatus.REVOKED;
        this.revokedAt = at;
        this.nextAttemptAt = null;
        this.lastError = null;
    }

    /** Stays REVOKE_PENDING. retryAt is null when no automatic retry is left. */
    void markFailed(String error, Instant retryAt) {
        this.lastError = error.length() > 500 ? error.substring(0, 500) : error;
        this.nextAttemptAt = retryAt;
    }

    /** A person has to act. Automatic retries stop. */
    public void escalate(Instant at) {
        this.escalatedAt = at;
        this.nextAttemptAt = null;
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
    public int getRevokeAttempts() { return revokeAttempts; }
    public Instant getNextAttemptAt() { return nextAttemptAt; }
    public String getLastError() { return lastError; }
    public Instant getEscalatedAt() { return escalatedAt; }
    public boolean isEscalated() { return escalatedAt != null; }
}
