package com.lenny.accesscentral.access;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AccessRequestRepository extends JpaRepository<AccessRequest, Long> {

    /** Used in step 3: a repeated Idempotency-Key returns the original request. */
    Optional<AccessRequest> findByIdempotencyKey(String idempotencyKey);
}
