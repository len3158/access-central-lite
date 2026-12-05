package com.lenny.accesscentral.access;

import com.lenny.accesscentral.access.AccessRequestService.NewAccessRequest;
import com.lenny.accesscentral.entitlement.EntitlementRepository;
import com.lenny.accesscentral.entitlement.EntitlementStatus;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.net.URI;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Write only. TODO GET endpoints to implement later, with the "who can see what" rules. */
@RestController
@RequestMapping("/api/access-requests")
public class AccessRequestController {

    /** One spelling of the header name, shared by the controller and the tests. */
    public static final String IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

    /** What the API returns. Never the JPA entity itself, so the API shape doesn't leak the table. */
    public record RequestView(Long id, String requesterId, String targetSystem, String roleRequested,
                              String justification, AccessRequestStatus status, String createdAt,
                              String decidedBy, String decidedAt, EntitlementView entitlement) {
    }

    /** The access granted by this request, if any. */
    public record EntitlementView(Long id, EntitlementStatus status, String provisionedAt) {
    }

    public record Rejection(@NotBlank @Size(max = 500) String reason) {
    }

    private final AccessRequestService service;
    private final EntitlementRepository entitlements;

    public AccessRequestController(AccessRequestService service, EntitlementRepository entitlements) {
        this.service = service;
        this.entitlements = entitlements;
    }

    /** returns 201 when created for the first time; 200 OK with the original request on a replay. A missing header
     * returns 400. */
    @PostMapping
    public ResponseEntity<RequestView> create(@RequestHeader(IDEMPOTENCY_KEY_HEADER) String key,
                                              @Valid @RequestBody NewAccessRequest body,
                                              Authentication auth) {
        var result = service.create(auth.getName(), key, body);
        RequestView view = view(result.request());
        return result.created()
                ? ResponseEntity.created(URI.create("/api/access-requests/" + view.id())).body(view)
                : ResponseEntity.ok(view);
    }

    /** 200 with the approved request and its entitlement. Also 200 (no-op) for a duplicate approval. */
    @PostMapping("/{id}/approve")
    public RequestView approve(@PathVariable Long id, Authentication auth) {
        return view(service.approve(id, auth.getName()));
    }

    @PostMapping("/{id}/reject")
    public RequestView reject(@PathVariable Long id, @Valid @RequestBody Rejection body, Authentication auth) {
        return view(service.reject(id, auth.getName(), body.reason()));
    }

    private RequestView view(AccessRequest r) {
        EntitlementView entitlement = entitlements.findByRequestId(r.getId())
                .map(e -> new EntitlementView(e.getId(), e.getStatus(), e.getProvisionedAt().toString()))
                .orElse(null);
        return new RequestView(r.getId(), r.getRequesterId(), r.getTargetSystem(), r.getRoleRequested(),
                r.getJustification(), r.getStatus(), String.valueOf(r.getCreatedAt()), r.getDecidedBy(),
                r.getDecidedAt() == null ? null : r.getDecidedAt().toString(), entitlement);
    }
}
