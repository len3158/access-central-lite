import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Role } from '../auth/role';
import { RequestForm, Submitted } from './request-form';
import { AccessRequest, REQUESTS_URL, RequestPage, RequestStatus } from './requests.api';
import { StatusBadge } from './status-badge';

const PAGE_SIZE = 20;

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

  protected readonly seesEveryone = this.auth.seesEveryone;

  /** Only requesters may create requests (an auditor would get 403), so only they see the form. */
  protected readonly canRequest = computed(() => this.auth.hasRole(Role.Requester));

  /** The confirmation shown after a submit. */
  protected readonly notice = signal<string | null>(null);

  protected readonly page = signal(0);

  /** Refetches by itself whenever page() changes. */
  protected readonly requests = httpResource<RequestPage>(() => ({
    url: REQUESTS_URL,
    params: { page: this.page(), size: PAGE_SIZE },
  }));

  protected readonly rows = computed(() => (this.requests.hasValue() ? this.requests.value().content : []));
  protected readonly total = computed(() => (this.requests.hasValue() ? this.requests.value().totalElements : 0));
  protected readonly lastPage = computed(() => Math.max(0, Math.ceil(this.total() / PAGE_SIZE) - 1));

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

  protected onSubmitted({ request, created }: Submitted): void {
    this.notice.set(
      created
        ? `Request #${request.id} submitted. It's waiting for an approver.`
        : `This request was already submitted as #${request.id}. Nothing new was created.`,
    );
    this.requests.reload();
  }

  protected previous(): void {
    this.page.update((p) => Math.max(0, p - 1));
  }

  protected next(): void {
    this.page.update((p) => Math.min(this.lastPage(), p + 1));
  }
}
