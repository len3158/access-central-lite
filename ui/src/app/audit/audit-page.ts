import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { APP_CONFIG, endpoints } from '../app-config';
import { Pager } from '../shared/pager';
import {
  actionsIn,
  AUDIT_TONES,
  AuditGroup,
  AuditPage as AuditLogPage,
  entityLabel,
} from './audit.api';

/**
 * The audit log, read-only: every change, written in the same transaction as the change itself.
 * The server returns it oldest first; the screen opens on the last page so the newest entries
 * show first, and the pager goes back in time. The filters are applied by the server, so they
 * cover the whole log, not just the page on screen.
 */
@Component({
  selector: 'app-audit-page',
  imports: [DatePipe, Pager],
  templateUrl: './audit-page.html',
  styleUrl: './audit-page.css',
})
export class AuditPage {
  private readonly api = endpoints(inject(APP_CONFIG));
  protected readonly pageSize = inject(APP_CONFIG).audit.pageSize;

  protected readonly filters = [
    { group: null, label: 'All' },
    { group: AuditGroup.Requests, label: 'Requests' },
    { group: AuditGroup.Revocations, label: 'Revocations' },
    { group: AuditGroup.Escalations, label: 'Escalations' },
  ] as const;
  protected readonly group = signal<AuditGroup | null>(null);

  protected readonly page = signal(0);
  /** Set once an answer has moved the screen to the newest page; cleared when the filter changes. */
  private jumpedToNewest = false;

  protected readonly log = httpResource<AuditLogPage>(() => {
    const group = this.group();
    return {
      url: this.api.auditLog,
      params: {
        page: this.page(),
        size: this.pageSize,
        ...(group && { actions: actionsIn(group).join(',') }),
      },
    };
  });

  protected readonly total = computed(() =>
    this.log.hasValue() ? this.log.value().totalElements : 0,
  );
  private readonly lastPage = computed(() =>
    Math.max(0, Math.ceil(this.total() / this.pageSize) - 1),
  );

  /** Newest first within the page, to match opening on the newest page. */
  protected readonly rows = computed(() =>
    (this.log.hasValue() ? [...this.log.value().content].reverse() : []).map((e) => ({
      ...e,
      entity: entityLabel(e),
      tone: AUDIT_TONES[e.action],
      isSystem: e.actorId.startsWith('system:'),
    })),
  );

  protected filterBy(group: AuditGroup | null) {
    if (group === this.group()) {
      return;
    }
    // A filtered log has its own size: start again from its first page, then jump to its newest.
    this.jumpedToNewest = false;
    this.page.set(0);
    this.group.set(group);
  }

  constructor() {
    // The first answer gives the size of the log: jump to its last page, where the newest entries are.
    // Only when there is one: setting the page to the one already loaded would fetch it a second time.
    // Signals are read before the flag: an effect only re-runs for the signals its last run read,
    // so returning early on the flag first would stop it for good. 'resolved' rather than hasValue(),
    // so a value left over from the previous filter can't trigger the jump.
    effect(() => {
      const answered = this.log.status() === 'resolved';
      const lastPage = this.lastPage();
      if (this.jumpedToNewest || !answered) {
        return;
      }
      this.jumpedToNewest = true;
      if (lastPage > 0) {
        this.page.set(lastPage);
      }
    });
  }
}
