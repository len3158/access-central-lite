const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long something has been waiting, in plain words: "just now", "12 min", "3 hours", "2 days". */
export function waitingFor(since: string, now: number = Date.now()): string {
  const elapsed = Math.max(0, now - Date.parse(since));
  if (elapsed < MINUTE) {
    return 'just now';
  }
  if (elapsed < HOUR) {
    return `${Math.floor(elapsed / MINUTE)} min`;
  }
  if (elapsed < 2 * DAY) {
    const hours = Math.floor(elapsed / HOUR);
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  return `${Math.floor(elapsed / DAY)} days`;
}
