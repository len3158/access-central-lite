import { httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { APP_CONFIG, endpoints } from '../app-config';
import { AuthService } from '../auth/auth.service';
import { AccessRequest, RequestPage, RequestStatus } from '../requests/requests.api';
import { Pager } from '../shared/pager';
import { waitingFor } from '../shared/waiting-for';

/**
 * The approval queue: everyone's pending requests, oldest first, so nothing waits forever.
 * The approver's own requests are listed too, marked "You": the server refuses to let them
 * decide those (separation of duties), and the UI shows that refusal instead of hiding the row.
 */
@Component({
  selector: 'app-approvals-page',
  imports: [Pager],
  templateUrl: './approvals-page.html',
  styleUrl: './approvals-page.css',
})
export class ApprovalsPage {
  private readonly auth = inject(AuthService);
  private readonly config = inject(APP_CONFIG).requests;
  private readonly api = endpoints(inject(APP_CONFIG));

  protected readonly page = signal(0);
  protected readonly pageSize = this.config.pageSize;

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
}
