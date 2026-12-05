package com.lenny.accesscentral.access;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AccessRequestRepository extends JpaRepository<AccessRequest, Long> {

    /** A repeated Idempotency-Key returns the original request. */
    Optional<AccessRequest> findByIdempotencyKey(String idempotencyKey);

    /**
     * SELECT ... FOR UPDATE: locks the row until the transaction ends.
     * A second delivery of the same decision waits here, then reads the status the first one committed.
     * Every change to a request or its entitlement takes this lock first, so they always run one at a time.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from AccessRequest r where r.id = :id")
    Optional<AccessRequest> findByIdForUpdate(@Param("id") Long id);

    /** Both filters are optional: a null status means any status, a null requester means everyone's. */
    @Query("""
            select r from AccessRequest r
            where (:status is null or r.status = :status)
              and (:requesterId is null or r.requesterId = :requesterId)
            """)
    Page<AccessRequest> search(@Param("status") AccessRequestStatus status,
                               @Param("requesterId") String requesterId,
                               Pageable pageable);
}
