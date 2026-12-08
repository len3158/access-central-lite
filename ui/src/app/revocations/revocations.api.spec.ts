import { pendingRevocation } from '../../testing/fixtures';
import { PendingRevocation, RevocationState, stateOf } from './revocations.api';

const base: PendingRevocation = pendingRevocation('retrying', { attempts: 1, nextAttemptAt: null });

describe('stateOf', () => {
  it('is retrying while a next attempt is scheduled', () => {
    expect(stateOf({ ...base, nextAttemptAt: '2026-12-07T10:40:15Z' })).toBe(
      RevocationState.Retrying,
    );
  });

  it('waits for escalation once no retry is scheduled', () => {
    expect(stateOf({ ...base, attempts: 3 })).toBe(RevocationState.AwaitingEscalation);
  });

  it('is escalated once the reconciliation job has flagged it, whatever else is set', () => {
    expect(stateOf({ ...base, escalated: true, escalatedAt: '2026-12-07T10:55:00Z' })).toBe(
      RevocationState.Escalated,
    );
    expect(stateOf({ ...base, escalated: true, nextAttemptAt: '2026-12-07T10:56:00Z' })).toBe(
      RevocationState.Escalated,
    );
  });
});
