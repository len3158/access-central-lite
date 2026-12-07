import { Component, computed, input } from '@angular/core';
import { RequestStatus } from './requests.api';

/** A Record over the enum: adding a status without a label is a compile error. */
const LABELS: Record<RequestStatus, string> = {
  [RequestStatus.Pending]: 'Pending',
  [RequestStatus.Approved]: 'Approved',
  [RequestStatus.Rejected]: 'Rejected',
  [RequestStatus.RevokePending]: 'Revoke pending',
  [RequestStatus.Revoked]: 'Revoked',
};

/** A request's status as a coloured pill. Colours also differ in lightness, not only hue. */
@Component({
  selector: 'app-status-badge',
  template: `<span class="badge" [class]="status().toLowerCase()">{{ label() }}</span>`,
  styles: `
    .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; white-space: nowrap; }
    .pending { background: #fef3c7; color: #92400e; }
    .approved { background: #dcfce7; color: #166534; }
    .rejected { background: #f1f5f9; color: #475569; }
    .revoke_pending { background: #ffedd5; color: #9a3412; }
    .revoked { background: #e2e8f0; color: #334155; }
  `,
})
export class StatusBadge {
  readonly status = input.required<RequestStatus>();
  protected readonly label = computed(() => LABELS[this.status()]);
}
