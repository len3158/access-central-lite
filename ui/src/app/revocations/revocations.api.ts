/** GET /api/reconciliation/pending, mirroring ReconciliationController.PendingRevocation. Times are ISO-8601. */
export interface PendingRevocation {
  entitlementId: number;
  requestId: number;
  userId: string;
  targetSystem: string;
  role: string;
  revokeRequestedAt: string;
  attempts: number;
  /** When the next automatic retry runs; null when none is scheduled (retries used up, or escalated). */
  nextAttemptAt: string | null;
  lastError: string | null;
  escalated: boolean;
  escalatedAt: string | null;
}

/** Where a pending revocation stands, worked out from the fields above. */
export enum RevocationState {
  /** An automatic retry is scheduled. */
  Retrying = 'RETRYING',
  /** No retry left, and the reconciliation job hasn't escalated it yet (it runs every few seconds). */
  AwaitingEscalation = 'AWAITING_ESCALATION',
  /** Handed to a person: the access may still exist on the target system. */
  Escalated = 'ESCALATED',
}

export function stateOf(p: PendingRevocation): RevocationState {
  if (p.escalated) {
    return RevocationState.Escalated;
  }
  return p.nextAttemptAt ? RevocationState.Retrying : RevocationState.AwaitingEscalation;
}
