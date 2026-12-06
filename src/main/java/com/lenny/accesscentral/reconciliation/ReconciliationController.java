package com.lenny.accesscentral.reconciliation;

import com.lenny.accesscentral.entitlement.EntitlementRepository;
import com.lenny.accesscentral.entitlement.EntitlementStatus;
import java.time.Instant;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Approvers and auditors (SecurityConfig). */
@RestController
public class ReconciliationController {

    /** One unconfirmed revocation. escalated = true means a person has to act. */
    public record PendingRevocation(Long entitlementId, Long requestId, String userId, String targetSystem,
                                    String role, String revokeRequestedAt, int attempts, String nextAttemptAt,
                                    String lastError, boolean escalated, String escalatedAt) {
    }

    private final EntitlementRepository entitlements;

    public ReconciliationController(EntitlementRepository entitlements) {
        this.entitlements = entitlements;
    }

    /** Every revocation the downstream system hasn't confirmed yet, oldest first. */
    @GetMapping("/api/reconciliation/pending")
    public List<PendingRevocation> pending() {
        return entitlements.findByStatusOrderById(EntitlementStatus.REVOKE_PENDING).stream()
                .map(e -> new PendingRevocation(e.getId(), e.getRequestId(), e.getUserId(), e.getTargetSystem(),
                        e.getRole(), text(e.getRevokeRequestedAt()), e.getRevokeAttempts(),
                        text(e.getNextAttemptAt()), e.getLastError(), e.isEscalated(), text(e.getEscalatedAt())))
                .toList();
    }

    private static String text(Instant instant) {
        return instant == null ? null : instant.toString();
    }
}
