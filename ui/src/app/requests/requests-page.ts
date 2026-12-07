import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpStatusCode, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, endpoints } from '../app-config';
import { AuthService } from '../auth/auth.service';
import { Role } from '../auth/role';
import { RequestForm, Submitted } from './request-form';
import { AccessRequest, RequestPage, RequestStatus } from './requests.api';
import { StatusBadge } from './status-badge';

/** The banner above the list. The tone picks its colour. */
export interface Notice {
  tone: 'success' | 'pending' | 'error';
  text: string;
}

/**
 * Access requests, oldest first: your own, or everyone's for approvers and auditors.
 * The server decides which rows come back; this page only shows them.
 */
@Component({
  selector: 'app-requests-page',
  imports: [DatePipe, StatusBadge, RequestForm],
  templateUrl: './requests-page.html',
  styleUrl: './requests-page.css',
})
export class RequestsPage {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG).requests;
  private readonly api = endpoints(inject(APP_CONFIG));

  protected readonly seesEveryone = this.auth.seesEveryone;

  /** Only requesters may create requests (an auditor would get 403), so only they see the form. */
  protected readonly canRequest = computed(() => this.auth.hasRole(Role.Requester));

  /** Auditors read only: no action column for someone who can't act on any row. */
  protected readonly canAct = computed(() => this.auth.hasRole(Role.Requester) || this.auth.hasRole(Role.Approver));

  protected readonly notice = signal<Notice | null>(null);

  /** The row asking "Revoke?" and the row whose revoke call is in flight. */
  protected readonly confirming = signal<number | null>(null);
  protected readonly revoking = signal<number | null>(null);

  protected readonly page = signal(0);

  /** Refetches by itself whenever page() changes. */
  protected readonly requests = httpResource<RequestPage>(() => ({
    url: this.api.accessRequests,
    params: { page: this.page(), size: this.config.pageSize },
  }));

  protected readonly rows = computed(() => (this.requests.hasValue() ? this.requests.value().content : []));
  protected readonly total = computed(() => (this.requests.hasValue() ? this.requests.value().totalElements : 0));
  protected readonly lastPage = computed(() => Math.max(0, Math.ceil(this.total() / this.config.pageSize) - 1));

  private readonly hasPendingRevocation = computed(() =>
    this.rows().some((r) => r.status === RequestStatus.RevokePending),
  );

  constructor() {
    // While a revocation waits for the target system, the server keeps retrying in the background.
    // Refresh the list so the row turns Revoked on its own once the target system confirms.
    effect((onCleanup) => {
      if (!this.hasPendingRevocation() || this.requests.isLoading()) {
        return;
      }
      const timer = setTimeout(() => this.requests.reload(), this.config.pendingRefreshMs);
      onCleanup(() => clearTimeout(timer));
    });
  }

  /** A short line under the badge: who decided, or what is still outstanding. */
  protected note(r: AccessRequest): string {
    switch (r.status) {
      case RequestStatus.Approved:
      case RequestStatus.Rejected:
        return r.decidedBy ? `by ${r.decidedBy}` : '';
      case RequestStatus.RevokePending:
        return 'Waiting for the target system to confirm';
      default:
        return '';
    }
  }

  /**
   * Mirrors the server's rule (RevocationService): only granted access can be revoked,
   * by its owner or by an approver. The server checks it again on the call.
   */
  protected canRevoke(r: AccessRequest): boolean {
    return (
      r.status === RequestStatus.Approved &&
      (this.auth.hasRole(Role.Approver) || r.requesterId === this.auth.user()?.username)
    );
  }

  protected onSubmitted({ request, created }: Submitted): void {
    this.notice.set({
      tone: 'success',
      text: created
        ? `Request #${request.id} submitted. It's waiting for an approver.`
        : `This request was already submitted as #${request.id}. Nothing new was created.`,
    });
    this.requests.reload();
  }

  /**
   * 200: the target system confirmed, the access is gone.
   * 202: accepted, but the target system hasn't confirmed yet. The service retries in the background,
   *      and escalates to a person if it keeps failing.
   */
  protected async revoke(r: AccessRequest): Promise<void> {
    this.confirming.set(null);
    this.revoking.set(r.id);
    try {
      const response = await firstValueFrom(
        this.http.post<AccessRequest>(this.api.revoke(r.id), null, { observe: 'response' }),
      );
      this.notice.set(
        response.status === HttpStatusCode.Accepted
          ? {
              tone: 'pending',
              text: `Revocation of #${r.id} accepted. ${r.targetSystem} hasn't confirmed yet, so it stays Revoke pending while the service retries automatically.`,
            }
          : { tone: 'success', text: `Access to ${r.targetSystem} (#${r.id}) revoked.` },
      );
    } catch (err) {
      const detail = err instanceof HttpErrorResponse ? err.error?.detail : undefined;
      this.notice.set({ tone: 'error', text: detail ?? `Couldn't revoke #${r.id}. Try again.` });
    } finally {
      this.revoking.set(null);
      this.requests.reload();
    }
  }

  protected previous(): void {
    this.page.update((p) => Math.max(0, p - 1));
  }

  protected next(): void {
    this.page.update((p) => Math.min(this.lastPage(), p + 1));
  }
}
