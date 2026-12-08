/** Shapes returned by GET /api/audit-log, mirroring AuditController's records. */

/** Mirrors com.lenny.accesscentral.audit.AuditAction. */
export enum AuditAction {
  RequestCreated = 'REQUEST_CREATED',
  Approved = 'APPROVED',
  Rejected = 'REJECTED',
  Provisioned = 'PROVISIONED',
  RevokeRequested = 'REVOKE_REQUESTED',
  RevokeFailed = 'REVOKE_FAILED',
  RevokeRetried = 'REVOKE_RETRIED',
  RevokeCompleted = 'REVOKE_COMPLETED',
  ReconciliationFlagged = 'RECONCILIATION_FLAGGED',
  Escalated = 'ESCALATED',
}

/** The entity types the server writes (AccessRequestService.ENTITY and ENTITLEMENT_ENTITY). */
export enum AuditEntityType {
  AccessRequest = 'ACCESS_REQUEST',
  Entitlement = 'ENTITLEMENT',
}

export interface AuditEntry {
  id: number;
  /** A username, or a background job such as "system:retry-scheduler". */
  actorId: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: number;
  details: string;
  timestamp: string;
}

export interface AuditPage {
  content: AuditEntry[];
  page: number;
  size: number;
  totalElements: number;
}

/** How an action reads at a glance: which colour family its badge uses. */
export enum AuditTone {
  Request = 'request',
  Decline = 'decline',
  Revocation = 'revocation',
  Failure = 'failure',
  Alarm = 'alarm',
}

/** A Record over the enum: a new action without a tone is a compile error. */
export const AUDIT_TONES: Record<AuditAction, AuditTone> = {
  [AuditAction.RequestCreated]: AuditTone.Request,
  [AuditAction.Approved]: AuditTone.Request,
  [AuditAction.Provisioned]: AuditTone.Request,
  [AuditAction.Rejected]: AuditTone.Decline,
  [AuditAction.RevokeRequested]: AuditTone.Revocation,
  [AuditAction.RevokeRetried]: AuditTone.Revocation,
  [AuditAction.RevokeCompleted]: AuditTone.Revocation,
  [AuditAction.RevokeFailed]: AuditTone.Failure,
  [AuditAction.ReconciliationFlagged]: AuditTone.Alarm,
  [AuditAction.Escalated]: AuditTone.Alarm,
};

export function entityLabel(e: AuditEntry): string {
  return e.entityType === AuditEntityType.AccessRequest
    ? `Request #${e.entityId}`
    : `Entitlement #${e.entityId}`;
}

/** The filters on the audit screen: each groups actions the server can filter by. */
export enum AuditGroup {
  Requests = 'requests',
  Revocations = 'revocations',
  Escalations = 'escalations',
}

/** A Record over the enum: a new action that belongs to no filter is a compile error. */
export const AUDIT_GROUPS: Record<AuditAction, AuditGroup> = {
  [AuditAction.RequestCreated]: AuditGroup.Requests,
  [AuditAction.Approved]: AuditGroup.Requests,
  [AuditAction.Rejected]: AuditGroup.Requests,
  [AuditAction.Provisioned]: AuditGroup.Requests,
  [AuditAction.RevokeRequested]: AuditGroup.Revocations,
  [AuditAction.RevokeFailed]: AuditGroup.Revocations,
  [AuditAction.RevokeRetried]: AuditGroup.Revocations,
  [AuditAction.RevokeCompleted]: AuditGroup.Revocations,
  [AuditAction.ReconciliationFlagged]: AuditGroup.Escalations,
  [AuditAction.Escalated]: AuditGroup.Escalations,
};

/** The actions in a group, as the server's `actions` parameter takes them. */
export function actionsIn(group: AuditGroup): AuditAction[] {
  return (Object.keys(AUDIT_GROUPS) as AuditAction[]).filter((a) => AUDIT_GROUPS[a] === group);
}
