package com.lenny.accesscentral.access;

import com.lenny.accesscentral.access.AccessRequestService.NewAccessRequest;
import jakarta.validation.Valid;
import java.net.URI;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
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
                              String decidedBy, String decidedAt) {

        static RequestView of(AccessRequest r) {
            return new RequestView(r.getId(), r.getRequesterId(), r.getTargetSystem(), r.getRoleRequested(),
                    r.getJustification(), r.getStatus(), String.valueOf(r.getCreatedAt()), r.getDecidedBy(),
                    r.getDecidedAt() == null ? null : r.getDecidedAt().toString());
        }
    }

    private final AccessRequestService service;

    public AccessRequestController(AccessRequestService service) {
        this.service = service;
    }

    /** returns 201 when created for the first time; 200 OK with the original request on a replay. A missing header
     * returns 400. */
    @PostMapping
    public ResponseEntity<RequestView> create(@RequestHeader(IDEMPOTENCY_KEY_HEADER) String key,
                                              @Valid @RequestBody NewAccessRequest body,
                                              Authentication auth) {
        var result = service.create(auth.getName(), key, body);
        RequestView view = RequestView.of(result.request());
        return result.created()
                ? ResponseEntity.created(URI.create("/api/access-requests/" + view.id())).body(view)
                : ResponseEntity.ok(view);
    }
}
