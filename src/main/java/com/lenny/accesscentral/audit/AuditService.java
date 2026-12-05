package com.lenny.accesscentral.audit;

import java.time.Clock;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * The only way to write an audit entry.
 *
 * MANDATORY: this method refuses to run unless a business transaction is already open.
 * So an audit entry is always saved together with the state change it describes, or not at all:
 * there can never be a state change without its audit entry (rule 4), or an entry for a change
 * that was rolled back.
 */
@Service
public class AuditService {

    private final AuditLogRepository repository;
    private final Clock clock;

    public AuditService(AuditLogRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public AuditLogEntry record(String actorId, AuditAction action, String entityType, Long entityId, String details) {
        return repository.save(new AuditLogEntry(actorId, action, entityType, entityId, details, clock.instant()));
    }
}
