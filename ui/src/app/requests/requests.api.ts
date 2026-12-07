/** Shapes returned by /api/access-requests, mirroring AccessRequestController's records. */

export type RequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKE_PENDING' | 'REVOKED';

export type EntitlementStatus = 'ACTIVE' | 'REVOKE_PENDING' | 'REVOKED';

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
