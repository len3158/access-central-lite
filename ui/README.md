# Access Central lite: UI

An Angular 22 client for the Access Central API. The main [README](../README.md) covers what each screen shows and the decisions behind the UI. This file covers how the `ui/` folder works.

## Run it

Start the API first (`./mvnw spring-boot:run` in the repo root), then:

```bash
npm install
npm start        # http://localhost:4200
```

Pick alice, bob or carol on the sign-in screen. Refreshing the page signs you out: credentials are kept in memory only.

## Scripts

| Command | Does |
|---|---|
| `npm start` | dev server with the API proxy, reloads on save |
| `npm test` | type check (app and specs), lint, then all component tests once |
| `npx ng test` | the component tests alone, in watch mode |
| `npm run lint` | angular-eslint: TypeScript, template and accessibility rules |
| `npm run build` | production build into `dist/` |

## How it talks to the API

- **Proxy, not CORS.** `proxy.conf.json` forwards `/api` from `localhost:4200` to Spring on `127.0.0.1:8080`. The browser sees one origin, so the API needs no CORS rules. To point at another backend, change the `target` there.
- **One interceptor** (`src/app/auth/auth.interceptor.ts`) handles every call under the API's base URL:
  - It adds `Authorization: Basic …` from the signed-in user.
  - It adds `X-Requested-With: XMLHttpRequest`, so Spring answers a 401 without making the browser show its login popup.
  - A 401 on a signed-in call signs you out and goes back to Sign in.
- **Errors** come back as `application/problem+json`. Screens show the server's `detail` text rather than inventing their own.

## Configuration

Every tunable value is in `src/environments/`, typed by `AppConfig` in `src/app/app-config.ts`:

- **Values:** the API base URL, page sizes, refresh rates, field limits (which must match the server's validation), and the demo accounts shown on sign-in.
- **Which file:**
  - `environment.development.ts` is used by `npm start`. Angular's `fileReplacements` swaps it in.
  - `environment.ts` is used by the production build. It has `demo: null`, so no demo accounts are offered.
- **In code:** values are read with `inject(APP_CONFIG)`, so a test can provide different ones.

The production build expects to be served from the same origin as the API. Serving it from Spring isn't set up: this project runs the UI through the dev server.

## Tests

The tests are Vitest component tests run through `ng test`, against Angular's `HttpTestingController`. No backend is needed.

- **Fixtures:** response payloads live as JSON in `src/testing/fixtures/`, one file per API resource. Specs load them through typed helpers in `src/testing/fixtures.ts`, such as `accessRequest('pending')` and `auditPage([...])`. Each helper returns a fresh copy, so a test can change one safely.
- **Selectors:** specs find elements by `data-testid` with the helpers in `src/testing/dom.ts` (`byTestId`, `allByTestId`, `textAt`), or by role and aria attributes. They never use a column position or search the whole page's text. Any element a test reads gets a `data-testid`.
- **Config in tests:** an override is typed `const config: AppConfig = {...}`, so a renamed setting fails the type check instead of silently doing nothing.
- **Timing:** while a request is waiting for its test answer, use `TestBed.tick()` rather than `fixture.whenStable()`, which would wait for that request forever. Polling tests use `vi.useFakeTimers({ shouldAdvanceTime: true })`.

## Layout

```
src/app/
  app-config.ts    AppConfig, the APP_CONFIG token, the endpoint paths
  app.routes.ts    routes and the guard on each
  auth/            sign-in state (signals), interceptor, authGuard, roleGuard, the Role enum
  login/           sign in
  shell/           the nav bar; tabs by role
  requests/        my / all requests, the request form, status badges, request types and enums
  approvals/       the approval queue
  revocations/     pending revocations, retry now, the demo switch
  audit/           the audit log, its filters, action enums
  shared/          pager, notice banner, "waiting for" text
src/environments/  settings for development and production
src/testing/       fixtures and DOM helpers for the specs
```
