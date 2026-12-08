import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject } from '@angular/core';
import { APP_CONFIG, endpoints } from '../app-config';
import { AuthService } from '../auth/auth.service';
import { Role } from '../auth/role';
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
  imports: [DatePipe, DemoSwitch],
  templateUrl: './revocations-page.html',
  styleUrl: './revocations-page.css',
})
export class RevocationsPage {
  private readonly config = inject(APP_CONFIG).revocations;
  private readonly api = endpoints(inject(APP_CONFIG));

  /** The demo switch is for approvers; auditors only read. */
  protected readonly canUseDemoSwitch = inject(AuthService).hasRole(Role.Approver);

  protected readonly pending = httpResource<PendingRevocation[]>(() => this.api.pendingRevocations);

  protected readonly rows = computed(() =>
    (this.pending.hasValue() ? this.pending.value() : []).map((p) => {
      const state = stateOf(p);
      return { ...p, state, label: STATE_LABELS[state], css: state.toLowerCase() };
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
}
