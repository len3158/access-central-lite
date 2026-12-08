package com.lenny.accesscentral.entitlement;

import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.stereotype.Component;

/**
 * Stub downstream system: there is no real payments-ledger behind it, so it cannot really remove a grant
 * or end sessions. It confirms every revoke, unless switched to failing, which simulates an outage.
 *
 * Tests flip the switch directly with setFailing(...). The demo endpoint (DownstreamDemoController)
 * flips the same switch over HTTP, for a live walkthrough only.
 */
@Component
public class FailingDownstreamAdapter implements DownstreamAdapter {

    private final AtomicBoolean failing = new AtomicBoolean(false);

    public void setFailing(boolean fail) {
        failing.set(fail);
    }

    public boolean isFailing() {
        return failing.get();
    }

    @Override
    public void revoke(String userId, String targetSystem, String role) {
        if (failing.get()) {
            throw new IllegalStateException(targetSystem + " did not confirm the revoke (simulated outage)");
        }
    }
}
