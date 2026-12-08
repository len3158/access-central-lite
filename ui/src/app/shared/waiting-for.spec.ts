import { waitingFor } from './waiting-for';

describe('waitingFor', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it('reads like plain words', () => {
    expect(waitingFor(ago(20_000), now)).toBe('just now');
    expect(waitingFor(ago(12 * 60_000), now)).toBe('12 min');
    expect(waitingFor(ago(60 * 60_000), now)).toBe('1 hour');
    expect(waitingFor(ago(30 * 60 * 60_000), now)).toBe('30 hours');
    expect(waitingFor(ago(3 * 24 * 60 * 60_000), now)).toBe('3 days');
  });

  it('never goes negative when the clocks disagree', () => {
    expect(waitingFor(new Date(now + 5000).toISOString(), now)).toBe('just now');
  });
});
