import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpStatusCode, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, endpoints } from '../app-config';
import { AuthService } from '../auth/auth.service';
import { Role } from '../auth/role';
import { Notice, NoticeBanner } from '../shared/notice-banner';
import { DemoSwitch } from './demo-switch';
import { PendingRevocation, RevocationState, stateOf } from './revocations.api';

const STATE_LABELS: Record<RevocationState, string> = {
  [RevocationState.Retrying]: 'Retrying',
  [RevocationState.AwaitingEscalation]: 'Retries used up',
  [RevocationState.Escalated]: 'Escalated',
};

/**
 * Every revocation the target system hasn't confirmed yet, oldest first.
 * The server retries on its own and escalates what stays stuck; this screen shows where each one is,
 * and refreshes while it is open so it follows those background jobs.
 */
@Component({
  selector: 'app-revocations-page',
  imports: [DatePipe, DemoSwitch, NoticeBanner],
  templateUrl: './revocations-page.html',
  styleUrl: './revocations-page.css',
})
export class RevocationsPage {
  private readonly config = inject(APP_CONFIG).revocations;
  private readonly api = endpoints(inject(APP_CONFIG));

  private readonly http = inject(HttpClient);

  /** The demo switch and manual retries are for approvers; auditors only read. */
  protected readonly isApprover = inject(AuthService).hasRole(Role.Approver);

  protected readonly notice = signal<Notice | null>(null);
  /** The row whose manual retry is in flight. */
  protected readonly retryingNow = signal<number | null>(null);

  protected readonly pending = httpResource<PendingRevocation[]>(() => this.api.pendingRevocations);

  protected readonly rows = computed(() =>
    (this.pending.hasValue() ? this.pending.value() : []).map((p) => {
      const state = stateOf(p);
      // No automatic retry scheduled any more: only a person can try again.
      const canRetry = state !== RevocationState.Retrying;
      return { ...p, state, canRetry, label: STATE_LABELS[state], css: state.toLowerCase() };
    }),
  );

  protected readonly count = computed(() => this.rows().length);
  protected readonly retrying = computed(
    () => this.rows().filter((r) => r.state === RevocationState.Retrying).length,
  );
  protected readonly escalated = computed(
    () => this.rows().filter((r) => r.state === RevocationState.Escalated).length,
  );

  protected readonly refreshSeconds = Math.round(this.config.refreshRate / 1000);

  constructor() {
    // Follow the background retry and reconciliation jobs while the screen is open.
    effect((onCleanup) => {
      if (this.pending.isLoading()) {
        return;
      }
      const timer = setTimeout(() => this.pending.reload(), this.config.refreshRate);
      onCleanup(() => clearTimeout(timer));
    });
  }

  /**
   * One more attempt right now, for after someone has fixed the target system. It reuses the revoke
   * endpoint, which treats a revoke with no retry scheduled as a manual retry (audited as REVOKE_RETRIED).
   * 200: the target system confirmed, the access is gone.
   * 202: it failed again; nothing more is scheduled, so it stays here for a person to follow up.
   */
  protected async retryNow(r: PendingRevocation): Promise<void> {
    this.retryingNow.set(r.requestId);
    try {
      const response = await firstValueFrom(
        this.http.post(this.api.revoke(r.requestId), null, { observe: 'response' }),
      );
      this.notice.set(
        response.status === HttpStatusCode.Accepted
          ? {
              tone: 'error',
              text: `${r.targetSystem} still didn't confirm #${r.requestId}. It stays escalated: ${r.userId} may still have ${r.role} there.`,
            }
          : {
              tone: 'success',
              text: `${r.targetSystem} confirmed: ${r.userId} no longer has ${r.role} (#${r.requestId}).`,
            },
      );
    } catch (err) {
      const detail = err instanceof HttpErrorResponse ? err.error?.detail : undefined;
      this.notice.set({
        tone: 'error',
        text: detail ?? `Couldn't retry #${r.requestId}. Try again.`,
      });
    } finally {
      this.retryingNow.set(null);
      this.pending.reload();
    }
  }
}
