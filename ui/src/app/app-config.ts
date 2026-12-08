import { InjectionToken } from '@angular/core';
import { environment } from '../environments/environment';

/**
 * Every tunable value of the UI, in one place. The values live in src/environments/:
 * environment.development.ts for `ng serve`, environment.ts for a production build.
 * Code reads them with inject(APP_CONFIG), so a test can provide different values.
 */
export interface AppConfig {
  api: {
    /** Prefix of every backend call. The interceptor only adds credentials to calls under it. */
    baseUrl: string;
  };
  requests: {
    /** Rows per page of the request list. The server caps it at 100. */
    pageSize: number;
    /** How often the list refreshes while a revocation waits for the target system in (ms) */
    pendingRefreshRate: number;
  };
  audit: {
    /** Entries per page of the audit log. The server caps it at 200. */
    pageSize: number;
  };
  revocations: {
    /** How often the pending-revocations screen refreshes while it is open (in ms).*/
    refreshRate: number;
  };
  /**
   * Field limits. They must match the server's validation:
   * AccessRequestService.NewAccessRequest and AccessRequestController.Rejection.
   */
  limits: {
    roleMax: number;
    justificationMax: number;
    rejectReasonMax: number;
  };
  /**
   * Login shortcuts for the seeded demo users, or null to show none.
   * The password is the public demo one from the README, never a real credential.
   */
  demo: {
    accounts: { name: string; roles: string }[];
    password: string;
  } | null;
}

export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG', {
  providedIn: 'root',
  factory: () => environment,
});

/** Backend endpoints, built from the configured base URL. */
export function endpoints(config: AppConfig) {
  const api = config.api.baseUrl;
  return {
    me: `${api}/me`,
    systems: `${api}/systems`,
    accessRequests: `${api}/access-requests`,
    approve: (id: number) => `${api}/access-requests/${id}/approve`,
    reject: (id: number) => `${api}/access-requests/${id}/reject`,
    revoke: (id: number) => `${api}/access-requests/${id}/revoke`,
    pendingRevocations: `${api}/reconciliation/pending`,
    downstreamSwitch: `${api}/admin/downstream/fail-toggle`,
    auditLog: `${api}/audit-log`,
  };
}
