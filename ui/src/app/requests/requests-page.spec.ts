import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { APP_CONFIG, AppConfig } from '../app-config';
import { AuthService } from '../auth/auth.service';
import { environment } from '../../environments/environment.development';
import { Role } from '../auth/role';
import { AccessRequest, RequestPage, RequestStatus } from './requests.api';
import { RequestsPage } from './requests-page';

function request(id: number, overrides: Partial<AccessRequest> = {}): AccessRequest {
  return {
    id,
    requesterId: 'alice',
    targetSystem: 'payroll-db',
    roleRequested: 'read-only',
    justification: 'month end',
    status: RequestStatus.Pending,
    createdAt: '2026-12-02T10:05:33Z',
    decidedBy: null,
    decidedAt: null,
    entitlement: null,
    ...overrides,
  };
}

function page(content: AccessRequest[], totalElements = content.length, number = 0): RequestPage {
  return { content, page: number, size: 20, totalElements };
}

describe('RequestsPage', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<RequestsPage>;

  async function render(roles: Role[], username = 'alice', config: AppConfig = environment) {
    await TestBed.configureTestingModule({
      imports: [RequestsPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: config },
        {
          provide: AuthService,
          useValue: {
            user: () => ({ username, roles }),
            hasRole: (r: Role) => roles.includes(r),
            seesEveryone: () => roles.includes(Role.Approver) || roles.includes(Role.Auditor),
          },
        },
      ],
    }).compileComponents();
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RequestsPage);
    fixture.detectChanges();
    TestBed.tick();
    // Requesters also get the form, which loads the system list.
    backend.match('/api/systems').forEach((r) => r.flush(['payments-ledger', 'trade-reporting']));
    return fixture.nativeElement as HTMLElement;
  }

  async function answer(body: RequestPage, expectedPage = 0) {
    const req = backend.expectOne((r) => r.url === '/api/access-requests');
    expect(req.request.params.get('page')).toBe(String(expectedPage));
    expect(req.request.params.get('size')).toBe('20');
    req.flush(body);
    await fixture.whenStable();
  }

  afterEach(() => backend.verify());

  const headers = (el: HTMLElement) => [...el.querySelectorAll('th')].map((th) => th.textContent!.trim());
  const cells = (el: HTMLElement, row: number) =>
    [...el.querySelectorAll('tbody tr')[row].querySelectorAll('td')].map((td) => td.textContent!.replace(/\s+/g, ' ').trim());

  it('shows a requester their requests, without a requester column', async () => {
    const el = await render([Role.Requester]);
    await answer(page([request(12, { status: RequestStatus.Approved, decidedBy: 'bob' }), request(14)]));

    expect(el.querySelector('h1')!.textContent).toBe('My requests');
    expect(headers(el)).toEqual(['#', 'System', 'Role', 'Status', 'Created', 'Action']);
    expect(cells(el, 0).slice(0, 3)).toEqual(['12', 'payroll-db', 'read-only']);
    const status = el.querySelectorAll('tbody tr')[0];
    expect(status.querySelector('app-status-badge')!.textContent).toBe('Approved');
    expect(status.querySelector('.note')!.textContent).toBe('by bob');
    expect(cells(el, 1)[3]).toBe('Pending');
    expect(el.querySelector('.card-head .muted')!.textContent).toContain('2 requests');
  });

  it('adds the requester column for approvers and auditors', async () => {
    const el = await render([Role.Auditor]);
    await answer(page([request(12, { requesterId: 'alice' })]));

    expect(el.querySelector('h1')!.textContent).toBe('All requests');
    expect(headers(el)).toContain('Requester');
    expect(cells(el, 0)[1]).toBe('alice');
  });

  it('explains a pending revocation', async () => {
    const el = await render([Role.Requester]);
    await answer(page([request(7, { status: RequestStatus.RevokePending })]));

    expect(cells(el, 0)[3]).toContain('Revoke pending');
    expect(cells(el, 0)[3]).toContain('Waiting for the target system to confirm');
  });

  it('says so when there are no requests', async () => {
    const el = await render([Role.Requester]);
    await answer(page([]));

    expect(el.querySelector('table')).toBeNull();
    expect(el.textContent).toContain('No requests yet.');
  });

  it('offers a retry when loading fails', async () => {
    const el = await render([Role.Requester]);
    backend.expectOne((r) => r.url === '/api/access-requests').flush(null, { status: 500, statusText: 'Error' });
    await fixture.whenStable();

    expect(el.querySelector('[role=alert]')!.textContent).toContain("Couldn't load the requests");
    el.querySelector<HTMLButtonElement>('[role=alert] button')!.click();
    TestBed.tick();
    await answer(page([request(1)]));
    expect(el.querySelectorAll('tbody tr').length).toBe(1);
  });

  it('shows the request form to requesters only', async () => {
    const el = await render([Role.Requester]);
    await answer(page([]));
    expect(el.querySelector('app-request-form')).not.toBeNull();
  });

  it('hides the request form from an auditor, who may not create requests', async () => {
    const el = await render([Role.Auditor]);
    await answer(page([]));
    expect(el.querySelector('app-request-form')).toBeNull();
  });

  it('pages through more than 20 requests', async () => {
    const el = await render([Role.Approver]);
    await answer(page([request(1)], 45));

    expect(el.querySelector('.pager')!.textContent).toContain('Page 1 of 3');
    const [previous, next] = el.querySelectorAll<HTMLButtonElement>('.pager button');
    expect(previous.disabled).toBe(true);

    next.click();
    TestBed.tick();
    await answer(page([request(21)], 45, 1), 1);
    expect(el.querySelector('.pager')!.textContent).toContain('Page 2 of 3');
  });

  describe('revoke', () => {
    const revokeButton = (el: HTMLElement, row: number) =>
      [...el.querySelectorAll('tbody tr')[row].querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent!.trim() === 'Revoke',
      );

    async function confirmRevoke(el: HTMLElement, row: number) {
      revokeButton(el, row)!.click();
      await fixture.whenStable();
      el.querySelector<HTMLButtonElement>('.confirm .danger')!.click();
      // Not whenStable(): it would wait for the POST this test is about to answer.
      TestBed.tick();
      return backend.expectOne((r) => r.method === 'POST' && /\/api\/access-requests\/\d+\/revoke$/.test(r.url));
    }

    /** Lets the revoke call finish; the page then reloads the list, which the test answers next. */
    async function settle() {
      await new Promise((r) => setTimeout(r));
      TestBed.tick();
    }

    it('offers Revoke on your own granted access only', async () => {
      const el = await render([Role.Requester]);
      await answer(page([request(12, { status: RequestStatus.Approved }), request(14)]));

      expect(revokeButton(el, 0)).toBeDefined();
      expect(revokeButton(el, 1)).toBeUndefined();
    });

    it("lets an approver revoke someone else's access", async () => {
      const el = await render([Role.Approver, Role.Requester], 'bob');
      await answer(page([request(12, { requesterId: 'alice', status: RequestStatus.Approved })]));

      expect(revokeButton(el, 0)).toBeDefined();
    });

    it('gives an auditor no action column', async () => {
      const el = await render([Role.Auditor], 'carol');
      await answer(page([request(12, { status: RequestStatus.Approved })]));

      expect(headers(el)).not.toContain('Action');
      expect(el.querySelector('tbody button')).toBeNull();
    });

    it('asks before revoking, and Cancel backs out without a call', async () => {
      const el = await render([Role.Requester]);
      await answer(page([request(12, { status: RequestStatus.Approved, targetSystem: 'trade-reporting' })]));

      revokeButton(el, 0)!.click();
      await fixture.whenStable();
      expect(el.querySelector('.confirm')!.textContent).toContain('Revoke?');
      expect(el.querySelector('.confirm .danger')!.getAttribute('aria-label')).toBe(
        'Confirm: revoke access to trade-reporting',
      );

      el.querySelector<HTMLButtonElement>('.confirm .secondary')!.click();
      await fixture.whenStable();
      expect(el.querySelector('.confirm')).toBeNull();
      expect(revokeButton(el, 0)).toBeDefined();
    });

    it('confirms a revocation the target system accepted (200) and reloads the list', async () => {
      const el = await render([Role.Requester]);
      await answer(page([request(12, { status: RequestStatus.Approved, targetSystem: 'trade-reporting' })]));

      (await confirmRevoke(el, 0)).flush(request(12, { status: RequestStatus.Revoked }), { status: 200, statusText: 'OK' });
      await settle();
      await answer(page([request(12, { status: RequestStatus.Revoked })]));

      expect(el.querySelector('.notice.success')!.textContent).toContain('Access to trade-reporting (#12) revoked.');
      expect(revokeButton(el, 0)).toBeUndefined();
    });

    it('explains a 202: accepted, still waiting for the target system', async () => {
      const el = await render([Role.Requester]);
      await answer(page([request(12, { status: RequestStatus.Approved, targetSystem: 'trade-reporting' })]));

      (await confirmRevoke(el, 0)).flush(request(12, { status: RequestStatus.RevokePending }), {
        status: 202,
        statusText: 'Accepted',
      });
      await settle();
      await answer(page([request(12, { status: RequestStatus.RevokePending })]));

      const notice = el.querySelector('.notice.pending')!;
      expect(notice.getAttribute('role')).toBe('status');
      expect(notice.textContent).toContain("trade-reporting hasn't confirmed yet");
    });

    it("shows the server's reason when it refuses", async () => {
      const el = await render([Role.Requester]);
      await answer(page([request(12, { status: RequestStatus.Approved })]));

      (await confirmRevoke(el, 0)).flush(
        { status: 409, detail: 'Request has no entitlement to revoke' },
        { status: 409, statusText: 'Conflict' },
      );
      await settle();
      await answer(page([request(12, { status: RequestStatus.Approved })]));

      const notice = el.querySelector('.notice.error')!;
      expect(notice.getAttribute('role')).toBe('alert');
      expect(notice.textContent).toContain('Request has no entitlement to revoke');
    });

    it('refreshes the list while a revocation is pending, until it is confirmed', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const config = { ...environment, requests: { ...environment.requests, pendingRefreshMs: 1000 } };
        const el = await render([Role.Requester], 'alice', config);
        await answer(page([request(12, { status: RequestStatus.RevokePending })]));

        // Not yet: the refresh interval comes from the config.
        await vi.advanceTimersByTimeAsync(900);
        TestBed.tick();
        backend.expectNone((r) => r.url === '/api/access-requests');

        await vi.advanceTimersByTimeAsync(100);
        TestBed.tick();
        await answer(page([request(12, { status: RequestStatus.Revoked })]));
        expect(el.querySelector('app-status-badge')!.textContent).toBe('Revoked');

        // Nothing pending any more: no further refresh.
        await vi.advanceTimersByTimeAsync(15000);
        TestBed.tick();
        backend.expectNone((r) => r.url === '/api/access-requests');
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
