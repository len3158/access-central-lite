package com.lenny.accesscentral.reconciliation;

import com.lenny.accesscentral.entitlement.RevocationService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/**
 * Timers only, no logic. Tests switch them off (access.scheduling.enabled=false) and call the same
 * methods directly with a controllable clock, so they never sleep or depend on timing.
 */
@Configuration
@EnableScheduling
@ConditionalOnProperty(name = "access.scheduling.enabled", havingValue = "true")
public class ScheduledTasks {

    private final RevocationService revocations;
    private final ReconciliationJob reconciliation;

    public ScheduledTasks(RevocationService revocations, ReconciliationJob reconciliation) {
        this.revocations = revocations;
        this.reconciliation = reconciliation;
    }

    @Scheduled(fixedDelayString = "${access.scheduling.retry-interval}")
    void retryRevocations() {
        revocations.retryDue();
    }

    @Scheduled(fixedDelayString = "${access.scheduling.reconciliation-interval}")
    void reconcile() {
        reconciliation.run();
    }
}
