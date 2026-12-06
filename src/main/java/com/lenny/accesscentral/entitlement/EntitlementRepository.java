package com.lenny.accesscentral.entitlement;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EntitlementRepository extends JpaRepository<Entitlement, Long> {

    Optional<Entitlement> findByRequestId(Long requestId);

    List<Entitlement> findByStatusOrderById(EntitlementStatus status);

    /** Pending revocations whose next attempt is overdue. */
    List<Entitlement> findByStatusAndNextAttemptAtLessThanEqualOrderById(EntitlementStatus status, Instant now);
}
