import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { APP_CONFIG, endpoints } from '../app-config';
import { Pager } from '../shared/pager';
import { AUDIT_TONES, AuditPage as AuditLogPage, entityLabel } from './audit.api';

/**
 * The audit log, read-only: every change, written in the same transaction as the change itself.
 * The server returns it oldest first; the screen opens on the last page so the newest entries
 * show first, and the pager goes back in time.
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

  protected readonly page = signal(0);
  /** Set once the first answer has moved the screen to the newest page. */
  private jumpedToNewest = false;

  protected readonly log = httpResource<AuditLogPage>(() => ({
    url: this.api.auditLog,
    params: { page: this.page(), size: this.pageSize },
  }));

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

  constructor() {
    // The first answer gives the size of the log: jump to its last page, where the newest entries are.
    // Only when there is one: setting the page to the one already loaded would fetch it a second time.
    effect(() => {
      if (this.jumpedToNewest || !this.log.hasValue()) {
        return;
      }
      this.jumpedToNewest = true;
      if (this.lastPage() > 0) {
        this.page.set(this.lastPage());
      }
    });
  }
}
