import { HttpClient, HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, endpoints } from '../app-config';
import { AuthService } from '../auth/auth.service';
import { AccessRequest, RequestPage, RequestStatus } from '../requests/requests.api';
import { Notice, NoticeBanner } from '../shared/notice-banner';
import { Pager } from '../shared/pager';
import { waitingFor } from '../shared/waiting-for';

/**
 * The approval queue: everyone's pending requests, oldest first, so nothing waits forever.
 * The approver's own requests are listed too, marked "You": the server refuses to let them
 * decide those (separation of duties), and the UI shows that refusal instead of hiding the row.
 */
@Component({
  selector: 'app-approvals-page',
  imports: [Pager, NoticeBanner],
  templateUrl: './approvals-page.html',
  styleUrl: './approvals-page.css',
})
export class ApprovalsPage {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG).requests;
  protected readonly reasonMax = inject(APP_CONFIG).limits.rejectReasonMax;
  private readonly api = endpoints(inject(APP_CONFIG));

  protected readonly page = signal(0);
  protected readonly pageSize = this.config.pageSize;

  protected readonly notice = signal<Notice | null>(null);
  /** The row whose decision call is in flight: its buttons are disabled meanwhile. */
  protected readonly deciding = signal<number | null>(null);

  /** The row showing the reject form, and the reason typed into it. */
  protected readonly rejecting = signal<number | null>(null);
  protected readonly reason = signal('');

  protected readonly queue = httpResource<RequestPage>(() => ({
    url: this.api.accessRequests,
    params: { status: RequestStatus.Pending, page: this.page(), size: this.pageSize },
  }));

  protected readonly rows = computed(() => (this.queue.hasValue() ? this.queue.value().content : []));
  protected readonly total = computed(() => (this.queue.hasValue() ? this.queue.value().totalElements : 0));

  protected isMine(r: AccessRequest): boolean {
    return r.requesterId === this.auth.user()?.username;
  }

  protected waiting(r: AccessRequest): string {
    return waitingFor(r.createdAt);
  }

  /**
   * 200 also comes back for a request someone else already approved (a duplicate is not an error),
   * so the answer's decidedBy says who actually decided it.
   * 403 (your own request: separation of duties) and 409 (already rejected) show the server's reason.
   */
  protected async approve(r: AccessRequest): Promise<void> {
    this.deciding.set(r.id);
    try {
      const result = await firstValueFrom(this.http.post<AccessRequest>(this.api.approve(r.id), null));
      const me = this.auth.user()?.username;
      this.notice.set(
        result.decidedBy === me
          ? {
              tone: 'success',
              text: `Approved #${r.id}: ${r.requesterId} now has ${r.roleRequested} on ${r.targetSystem}.`,
            }
          : { tone: 'success', text: `#${r.id} was already approved by ${result.decidedBy}. Nothing changed.` },
      );
    } catch (err) {
      this.notice.set({ tone: 'error', text: this.refusal(err, `Couldn't approve #${r.id}. Try again.`) });
    } finally {
      this.deciding.set(null);
      this.queue.reload();
    }
  }

  protected startReject(r: AccessRequest): void {
    this.rejecting.set(r.id);
    this.reason.set('');
  }

  protected cancelReject(): void {
    this.rejecting.set(null);
    this.reason.set('');
  }

  /**
   * The reason is required (the server answers 400 to a blank one) and goes to the audit log.
   * Rejecting twice is a 200 no-op, so decidedBy again says who actually decided.
   * 403 (your own request) and 409 (already approved: revoke it instead) show the server's reason.
   */
  protected async reject(r: AccessRequest): Promise<void> {
    const reason = this.reason().trim();
    if (!reason) {
      return;
    }
    this.deciding.set(r.id);
    try {
      const result = await firstValueFrom(this.http.post<AccessRequest>(this.api.reject(r.id), { reason }));
      const me = this.auth.user()?.username;
      this.notice.set(
        result.decidedBy === me
          ? { tone: 'success', text: `Rejected #${r.id} from ${r.requesterId}. The reason is in the audit log.` }
          : { tone: 'success', text: `#${r.id} was already rejected by ${result.decidedBy}. Nothing changed.` },
      );
      this.cancelReject();
    } catch (err) {
      this.notice.set({ tone: 'error', text: this.refusal(err, `Couldn't reject #${r.id}. Try again.`) });
    } finally {
      this.deciding.set(null);
      this.queue.reload();
    }
  }

  private refusal(err: unknown, fallback: string): string {
    return (err instanceof HttpErrorResponse ? err.error?.detail : undefined) ?? fallback;
  }
}
