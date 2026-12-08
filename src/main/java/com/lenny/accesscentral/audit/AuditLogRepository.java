package com.lenny.accesscentral.audit;

import java.util.Collection;
import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.repository.Repository;

/**
 * Deliberately NOT a JpaRepository: that would inherit delete() and friends.
 * The application has no method to update or delete audit rows. Append and read only.
 */
public interface AuditLogRepository extends Repository<AuditLogEntry, Long> {

    AuditLogEntry save(AuditLogEntry entry);

    Page<AuditLogEntry> findAll(Pageable pageable);

    Page<AuditLogEntry> findByActionIn(Collection<AuditAction> actions, Pageable pageable);

    List<AuditLogEntry> findAllByOrderByIdAsc();
}
