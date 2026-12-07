/** Shapes returned by /api/access-requests, mirroring AccessRequestController's records. */

/** Mirrors com.lenny.accesscentral.access.AccessRequestStatus. */
export enum RequestStatus {
  Pending = 'PENDING',
  Approved = 'APPROVED',
  Rejected = 'REJECTED',
  RevokePending = 'REVOKE_PENDING',
  Revoked = 'REVOKED',
}

/** Mirrors com.lenny.accesscentral.entitlement.EntitlementStatus. */
export enum EntitlementStatus {
  Active = 'ACTIVE',
  RevokePending = 'REVOKE_PENDING',
  Revoked = 'REVOKED',
}

export interface Entitlement {
  id: number;
  status: EntitlementStatus;
  provisionedAt: string;
  revokedAt: string | null;
}

export interface AccessRequest {
  id: number;
  requesterId: string;
  targetSystem: string;
  roleRequested: string;
  justification: string;
  status: RequestStatus;
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  entitlement: Entitlement | null;
}

export interface RequestPage {
  content: AccessRequest[];
  page: number;
  size: number;
  totalElements: number;
}

/** POST /api/access-requests body. requesterId must be the signed-in user, or the server answers 403. */
export interface NewRequest {
  requesterId: string;
  targetSystem: string;
  roleRequested: string;
  justification: string;
}

export const REQUESTS_URL = '/api/access-requests';
export const SYSTEMS_URL = '/api/systems';
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
