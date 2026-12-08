package com.lenny.accesscentral.audit;

import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Read-only view of the audit log, oldest first. Auditors only (SecurityConfig).
 * Optional {@code actions} narrows it to those actions (e.g. {@code ?actions=ESCALATED,RECONCILIATION_FLAGGED}),
 * so a filter covers the whole log, not just the page on screen. An unknown action is a 400.
 */
@RestController
public class AuditController {

    /** What the API returns. Never the JPA entity itself. */
    public record AuditEntryView(Long id, String actorId, AuditAction action, String entityType, Long entityId,
                                 String details, String timestamp) {
    }

    public record AuditPage(List<AuditEntryView> content, int page, int size, long totalElements) {
    }

    private final AuditLogRepository repository;

    public AuditController(AuditLogRepository repository) {
        this.repository = repository;
    }

    @GetMapping("/api/audit-log")
    public AuditPage list(@RequestParam(defaultValue = "0") int page,
                          @RequestParam(defaultValue = "100") int size,
                          @RequestParam(required = false) List<AuditAction> actions) {
        var pageable = PageRequest.of(Math.max(page, 0), Math.clamp(size, 1, 200), Sort.by("id"));
        var result = actions == null || actions.isEmpty()
                ? repository.findAll(pageable)
                : repository.findByActionIn(actions, pageable);
        return new AuditPage(result.getContent().stream()
                .map(e -> new AuditEntryView(e.getId(), e.getActorId(), e.getAction(), e.getEntityType(),
                        e.getEntityId(), e.getDetails(), e.getTimestamp().toString()))
                .toList(),
                result.getNumber(), result.getSize(), result.getTotalElements());
    }
}
