package com.lenny.accesscentral.entitlement;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * DEMO ONLY: a "break the downstream system" switch, so the failed-revocation path
 * (revoke fails -> retries -> escalation) can be shown live to a person, over HTTP.
 *
 * Why it exists at all: the failure path is PROVEN by the test suite (RevocationReconciliationTest),
 * which flips the stub to failing directly in code, with no endpoint involved. This endpoint adds
 * nothing to that proof; it only lets the same scenario be demonstrated with curl in a walkthrough.
 *
 * Why it is fenced off twice:
 * 1. Only created when access.demo.fail-toggle-enabled=true. Set it to false (or leave it out) and the
 *    endpoint does not exist: requests to it are refused like any unknown path. A switch that
 *    deliberately breaks revocations must never ship to production.
 * 2. Even when enabled, only an APPROVER may call it (SecurityConfig).
 */
@RestController
@ConditionalOnProperty(name = "access.demo.fail-toggle-enabled", havingValue = "true")
public class DownstreamDemoController {

    public record Toggle(@NotNull Boolean fail) {
    }

    private final FailingDownstreamAdapter adapter;

    public DownstreamDemoController(FailingDownstreamAdapter adapter) {
        this.adapter = adapter;
    }

    /** The switch's current position, so a UI can show it. 404 like the POST when the demo is disabled. */
    @GetMapping("/api/admin/downstream/fail-toggle")
    public Map<String, Boolean> current() {
        return Map.of("fail", adapter.isFailing());
    }

    @PostMapping("/api/admin/downstream/fail-toggle")
    public Map<String, Boolean> toggle(@Valid @RequestBody Toggle body) {
        adapter.setFailing(body.fail());
        return Map.of("fail", body.fail());
    }
}
