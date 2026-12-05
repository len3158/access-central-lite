package com.lenny.accesscentral.audit;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.Immutable;

/**
 * Who did what, to which record, when and why.
 * {@code @Immutable}: Hibernate never issues an UPDATE for this entity. No setters either.
 */
@Entity
@Immutable
@Table(name = "audit_log")
public class AuditLogEntry {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private String actorId;
    @Enumerated(EnumType.STRING)
    private AuditAction action;
    private String entityType;
    private Long entityId;
    private String details;
    @Column(name = "occurred_at") // "timestamp" is a reserved word in SQL
    private Instant timestamp;

    /** Required by JPA only. */
    protected AuditLogEntry() {
    }

    /** Package-private: only the AuditService can create entries. */
    AuditLogEntry(String actorId, AuditAction action, String entityType, Long entityId, String details,
                         Instant timestamp) {
        this.actorId = actorId;
        this.action = action;
        this.entityType = entityType;
        this.entityId = entityId;
        this.details = details;
        this.timestamp = timestamp;
    }

    public Long getId() { return id; }
    public String getActorId() { return actorId; }
    public AuditAction getAction() { return action; }
    public String getEntityType() { return entityType; }
    public Long getEntityId() { return entityId; }
    public String getDetails() { return details; }
    public Instant getTimestamp() { return timestamp; }
}
