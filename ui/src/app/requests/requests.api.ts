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

export const REQUESTS_URL = '/api/access-requests';
