package com.lenny.accesscentral.entitlement;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EntitlementRepository extends JpaRepository<Entitlement, Long> {

    Optional<Entitlement> findByRequestId(Long requestId);

    List<Entitlement> findByStatusOrderById(EntitlementStatus status);
}
