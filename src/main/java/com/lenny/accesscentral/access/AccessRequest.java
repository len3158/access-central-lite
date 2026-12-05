package com.lenny.accesscentral.access;

import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/**
 * Someone ASKING for access. No public setters: state only changes through the named methods below,
 * so the object can never be put into a combination of fields that makes no sense.
 */
@Entity
@Table(name = "access_request")
public class AccessRequest {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private String requesterId;
    private String targetSystem;
    private String roleRequested;
    private String justification;
    @Enumerated(EnumType.STRING) // stored as text: reordering the enum can't change old rows' meaning
    private AccessRequestStatus status;
    private String idempotencyKey;
    private Instant createdAt;
    private String decidedBy;
    private Instant decidedAt;

    /** Required by JPA only. */
    protected AccessRequest() {
    }

    public AccessRequest(String requesterId, String targetSystem, String roleRequested, String justification,
                         String idempotencyKey, Instant createdAt) {
        this.requesterId = requesterId;
        this.targetSystem = targetSystem;
        this.roleRequested = roleRequested;
        this.justification = justification;
        this.idempotencyKey = idempotencyKey;
        this.createdAt = createdAt;
        this.status = AccessRequestStatus.PENDING;
    }

    void decide(AccessRequestStatus decision, String approverId, Instant at) {
        this.status = decision;
        this.decidedBy = approverId;
        this.decidedAt = at;
    }

    public void markRevokePending() { this.status = AccessRequestStatus.REVOKE_PENDING; }
    public void markRevoked() { this.status = AccessRequestStatus.REVOKED; }

    public Long getId() { return id; }
    public String getRequesterId() { return requesterId; }
    public String getTargetSystem() { return targetSystem; }
    public String getRoleRequested() { return roleRequested; }
    public String getJustification() { return justification; }
    public AccessRequestStatus getStatus() { return status; }
    public String getIdempotencyKey() { return idempotencyKey; }
    public Instant getCreatedAt() { return createdAt; }
    public String getDecidedBy() { return decidedBy; }
    public Instant getDecidedAt() { return decidedAt; }
}
