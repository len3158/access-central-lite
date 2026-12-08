/**
 * Test payloads, shaped exactly like the server's JSON. The data lives in ./fixtures/*.json;
 * these helpers hand out typed, fresh copies so no test can change what another test reads.
 * Pass overrides for the few fields a test cares about: accessRequest('approved', { id: 12 }).
 */
import { Me } from '../app/auth/auth.service';
import { AccessRequest, RequestPage } from '../app/requests/requests.api';
import { PendingRevocation } from '../app/revocations/revocations.api';
import { AuditEntry, AuditPage } from '../app/audit/audit.api';
import accessRequests from './fixtures/access-requests.json';
import auditEntries from './fixtures/audit-log.json';
import downstreamSwitches from './fixtures/downstream-switch.json';
import meUsers from './fixtures/me.json';
import pendingRevocations from './fixtures/pending-revocations.json';
import problems from './fixtures/problems.json';
import systemNames from './fixtures/systems.json';

export type AccessRequestFixture = keyof typeof accessRequests;
export type PendingRevocationFixture = keyof typeof pendingRevocations;
export type UserFixture = keyof typeof meUsers;
export type ProblemFixture = keyof typeof problems;

/** A problem+json error body, as Spring sends it. */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string;
}

// JSON carries enum values as plain strings; the cast is where the wire format meets the TypeScript enums.
const copy = <T>(value: unknown): T => structuredClone(value) as T;

export function accessRequest(
  name: AccessRequestFixture,
  overrides: Partial<AccessRequest> = {},
): AccessRequest {
  return { ...copy<AccessRequest>(accessRequests[name]), ...overrides };
}

/** One page of GET /api/access-requests. totalElements defaults to the rows given. */
export function requestPage(
  content: AccessRequest[],
  totalElements = content.length,
  page = 0,
): RequestPage {
  return { content, page, size: 20, totalElements };
}

export function pendingRevocation(
  name: PendingRevocationFixture,
  overrides: Partial<PendingRevocation> = {},
): PendingRevocation {
  return { ...copy<PendingRevocation>(pendingRevocations[name]), ...overrides };
}

/** The answer of GET /api/me for a seeded user. */
export function me(name: UserFixture): Me {
  return copy<Me>(meUsers[name]);
}

export function systems(): string[] {
  return copy<string[]>(systemNames);
}

export function problem(name: ProblemFixture): Problem {
  return copy<Problem>(problems[name]);
}

/** Flush options matching a problem fixture's status, for HttpTestingController. */
export function problemStatus(name: ProblemFixture): { status: number; statusText: string } {
  const p = problems[name];
  return { status: p.status, statusText: p.title };
}

/** GET/POST /api/admin/downstream/fail-toggle: the demo switch's position. */
export function downstreamSwitch(name: keyof typeof downstreamSwitches): { fail: boolean } {
  return copy<{ fail: boolean }>(downstreamSwitches[name]);
}

export function auditEntry(
  name: keyof typeof auditEntries,
  overrides: Partial<AuditEntry> = {},
): AuditEntry {
  return { ...copy<AuditEntry>(auditEntries[name]), ...overrides };
}

/** One page of GET /api/audit-log, oldest first like the server. */
export function auditPage(
  content: AuditEntry[],
  totalElements = content.length,
  page = 0,
  size = 50,
): AuditPage {
  return { content, page, size, totalElements };
}
