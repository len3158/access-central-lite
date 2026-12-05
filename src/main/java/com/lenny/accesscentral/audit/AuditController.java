package com.lenny.accesscentral.audit;

import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Read-only view of the audit log, oldest first. Auditors only (SecurityConfig). */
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
                          @RequestParam(defaultValue = "100") int size) {
        var result = repository.findAll(PageRequest.of(Math.max(page, 0), Math.clamp(size, 1, 200), Sort.by("id")));
        return new AuditPage(result.getContent().stream()
                .map(e -> new AuditEntryView(e.getId(), e.getActorId(), e.getAction(), e.getEntityType(),
                        e.getEntityId(), e.getDetails(), e.getTimestamp().toString()))
                .toList(),
                result.getNumber(), result.getSize(), result.getTotalElements());
    }
}
