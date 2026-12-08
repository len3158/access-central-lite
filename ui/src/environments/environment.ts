import { AppConfig } from '../app/app-config';

/** Settings for a production build (ng build). The UI is expected to be served next to the API. */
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
  // No demo shortcuts outside development.
  demo: null,
};
