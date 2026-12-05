package com.lenny.accesscentral.config;

import com.lenny.accesscentral.access.AccessRequestService;
import com.lenny.accesscentral.access.AccessRequestService.NewAccessRequest;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * One pre-approved example so the demo starts with an existing entitlement.
 * Created through the real service, so it is validated and audited like any other request.
 * Fixed idempotency key: running the seed twice creates nothing new.
 */
@Component
@ConditionalOnProperty(name = "access.seed-example", havingValue = "true")
public class SeedData implements ApplicationRunner {

    private static final String SEED_KEY = "00000000-0000-0000-0000-000000000001";

    private final AccessRequestService requests;

    public SeedData(AccessRequestService requests) {
        this.requests = requests;
    }

    @Override
    public void run(ApplicationArguments args) {
        var created = requests.create("alice", SEED_KEY, new NewAccessRequest(
                "alice", "trade-reporting", "READ_ONLY", "Seeded example: month-end reporting"));
        requests.approve(created.request().getId(), "bob");
    }
}
