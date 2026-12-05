package com.lenny.accesscentral.access;

import com.lenny.accesscentral.access.AccessRequestService.NewAccessRequest;
import com.lenny.accesscentral.entitlement.EntitlementRepository;
import com.lenny.accesscentral.entitlement.EntitlementStatus;
import com.lenny.accesscentral.entitlement.RevocationService;
import com.lenny.accesscentral.security.Roles;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.net.URI;
import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Request, decide and read access requests. Who may call what is in SecurityConfig. */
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
    public record EntitlementView(Long id, EntitlementStatus status, String provisionedAt, String revokedAt) {
    }

    public record Rejection(@NotBlank @Size(max = 500) String reason) {
    }

    public record RequestPage(List<RequestView> content, int page, int size, long totalElements) {
    }

    private final AccessRequestService service;
    private final RevocationService revocations;
    private final EntitlementRepository entitlements;

    public AccessRequestController(AccessRequestService service, RevocationService revocations,
                                   EntitlementRepository entitlements) {
        this.service = service;
        this.revocations = revocations;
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

    /**
     * Lists requests, optionally by status (?status=PENDING is the approval queue), oldest first.
     * Approvers and auditors see everyone's; anyone else sees only their own.
     * Page size is capped at 100 so nobody pulls the whole table in one call.
     */
    @GetMapping
    public RequestPage list(@RequestParam(required = false) AccessRequestStatus status,
                            @RequestParam(defaultValue = "0") int page,
                            @RequestParam(defaultValue = "20") int size,
                            Authentication auth) {
        var result = service.search(status, seesEveryone(auth) ? null : auth.getName(),
                PageRequest.of(Math.max(page, 0), Math.clamp(size, 1, 100), Sort.by("id")));
        return new RequestPage(result.getContent().stream().map(this::view).toList(),
                result.getNumber(), result.getSize(), result.getTotalElements());
    }

    /** Someone else's request is 404, not 403: see AccessRequestService.getVisibleTo. */
    @GetMapping("/{id}")
    public RequestView get(@PathVariable Long id, Authentication auth) {
        return view(service.getVisibleTo(id, auth.getName(), seesEveryone(auth)));
    }

    /**
     * 200 OK when the downstream system confirmed the access has been revoked.
     * 202 Accepted when revocation is still pending: the downstream call failed and a retry is scheduled
     * or, after escalation, a person has to act.
     */
    @PostMapping("/{id}/revoke")
    public ResponseEntity<RequestView> revoke(@PathVariable Long id, Authentication auth) {
        revocations.revoke(id, auth.getName(), Roles.has(auth, Roles.APPROVER), seesEveryone(auth));
        RequestView view = view(service.get(id));
        return ResponseEntity.status(view.status() == AccessRequestStatus.REVOKED ? HttpStatus.OK : HttpStatus.ACCEPTED)
                .body(view);
    }

    private static boolean seesEveryone(Authentication auth) {
        return Roles.has(auth, Roles.APPROVER) || Roles.has(auth, Roles.AUDITOR);
    }

    private RequestView view(AccessRequest r) {
        EntitlementView entitlement = entitlements.findByRequestId(r.getId())
                .map(e -> new EntitlementView(e.getId(), e.getStatus(), e.getProvisionedAt().toString(),
                        e.getRevokedAt() == null ? null : e.getRevokedAt().toString()))
                .orElse(null);
        return new RequestView(r.getId(), r.getRequesterId(), r.getTargetSystem(), r.getRoleRequested(),
                r.getJustification(), r.getStatus(), String.valueOf(r.getCreatedAt()), r.getDecidedBy(),
                r.getDecidedAt() == null ? null : r.getDecidedAt().toString(), entitlement);
    }
}
