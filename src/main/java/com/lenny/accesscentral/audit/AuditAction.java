package com.lenny.accesscentral.audit;

public enum AuditAction {
    REQUEST_CREATED,
    APPROVED,
    REJECTED,
    PROVISIONED,
    REVOKE_REQUESTED,
    REVOKE_FAILED,
    REVOKE_RETRIED,
    REVOKE_COMPLETED,
    RECONCILIATION_FLAGGED,
    ESCALATED
}
