import { AppConfig } from '../app/app-config';

/**
 * Settings for `ng serve` (npm start). The dev server forwards baseUrl to Spring:
 * the backend address itself is in proxy.conf.json.
 */
export const environment: AppConfig = {
  api: {
    baseUrl: '/api',
  },
  requests: {
    pageSize: 20,
    pendingRefreshRate: 5000,
  },
  audit: {
    pageSize: 50,
  },
  revocations: {
    refreshRate: 5000,
  },
  limits: {
    roleMax: 100,
    justificationMax: 500,
    rejectReasonMax: 500,
  },
  // The users seeded by the V1 migration, all with the public demo password.
  demo: {
    accounts: [
      { name: 'alice', roles: 'Requester' },
      { name: 'bob', roles: 'Requester · Approver' },
      { name: 'carol', roles: 'Auditor (read-only)' },
    ],
    password: 'demo-password',
  },
};
