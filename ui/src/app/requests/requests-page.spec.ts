import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { APP_CONFIG, AppConfig } from '../app-config';
import { AuthService } from '../auth/auth.service';
import { environment } from '../../environments/environment.development';
import { Role } from '../auth/role';
import {
  UserFixture,
  accessRequest,
  me,
  problem,
  problemStatus,
  requestPage,
  systems,
} from '../../testing/fixtures';
import { allByTestId, byTestId, hasTestId, textAt } from '../../testing/dom';
import { RequestPage } from './requests.api';
import { RequestsPage } from './requests-page';

describe('RequestsPage', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<RequestsPage>;

  async function render(user: UserFixture = 'alice', config: AppConfig = environment) {
    const { username, roles } = me(user);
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
    backend.match('/api/systems').forEach((r) => r.flush(systems()));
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

  const headers = (el: HTMLElement) =>
    [...el.querySelectorAll('th')].map((th) => th.textContent!.trim());
  const rows = (el: HTMLElement) => allByTestId(el, 'request');
  const field = (el: HTMLElement, row: number, testId: string) => textAt(rows(el)[row], testId);

  it('shows a requester their requests, without a requester column', async () => {
    const el = await render('alice');
    await answer(requestPage([accessRequest('approved'), accessRequest('pending')]));

    expect(el.querySelector('h1')!.textContent).toBe('My requests');
    expect(headers(el)).toEqual(['#', 'System', 'Role', 'Status', 'Created', 'Action']);
    expect(field(el, 0, 'id')).toBe('12');
    expect(field(el, 0, 'system')).toBe('payments-ledger');
    expect(field(el, 0, 'role')).toBe('READ_ONLY');
    expect(hasTestId(rows(el)[0], 'requester')).toBe(false);
    const status = byTestId(rows(el)[0], 'status');
    expect(status.querySelector('app-status-badge')!.textContent).toBe('Approved');
    expect(status.querySelector('.note')!.textContent).toBe('by bob');
    expect(field(el, 1, 'status')).toBe('Pending');
    expect(textAt(el, 'count')).toContain('2 requests');
  });

  it('adds the requester column for approvers and auditors', async () => {
    const el = await render('carol');
    await answer(requestPage([accessRequest('approved')]));

    expect(el.querySelector('h1')!.textContent).toBe('All requests');
    expect(headers(el)).toContain('Requester');
    expect(field(el, 0, 'requester')).toBe('alice');
  });

  it('explains a pending revocation', async () => {
    const el = await render('alice');
    await answer(requestPage([accessRequest('revokePending')]));

    expect(field(el, 0, 'status')).toContain('Revoke pending');
    expect(field(el, 0, 'status')).toContain('Waiting for the target system to confirm');
  });

  it('says so when there are no requests', async () => {
    const el = await render('alice');
    await answer(requestPage([]));

    expect(el.querySelector('table')).toBeNull();
    expect(textAt(el, 'empty')).toBe('No requests yet.');
  });

  it('offers a retry when loading fails', async () => {
    const el = await render('alice');
    backend
      .expectOne((r) => r.url === '/api/access-requests')
      .flush(null, { status: 500, statusText: 'Error' });
    await fixture.whenStable();

    expect(el.querySelector('[role=alert]')!.textContent).toContain("Couldn't load the requests");
    el.querySelector<HTMLButtonElement>('[role=alert] button')!.click();
    TestBed.tick();
    await answer(requestPage([accessRequest('pending')]));
    expect(rows(el).length).toBe(1);
  });

  it('shows the request form to requesters only', async () => {
    const el = await render('alice');
    await answer(requestPage([]));
    expect(el.querySelector('app-request-form')).not.toBeNull();
  });

  it('hides the request form from an auditor, who may not create requests', async () => {
    const el = await render('carol');
    await answer(requestPage([]));
    expect(el.querySelector('app-request-form')).toBeNull();
  });

  it('pages through more than 20 requests', async () => {
    const el = await render('bob');
    await answer(requestPage([accessRequest('pending')], 45));

    expect(el.querySelector('.pager')!.textContent).toContain('Page 1 of 3');
    const [previous, next] = el.querySelectorAll<HTMLButtonElement>('.pager button');
    expect(previous.disabled).toBe(true);

    next.click();
    TestBed.tick();
    await answer(requestPage([accessRequest('pending', { id: 21 })], 45, 1), 1);
    expect(el.querySelector('.pager')!.textContent).toContain('Page 2 of 3');
  });

  describe('revoke', () => {
    const revokeButton = (el: HTMLElement, row: number) =>
      [...rows(el)[row].querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent!.trim() === 'Revoke',
      );

    async function confirmRevoke(el: HTMLElement, row: number) {
      revokeButton(el, row)!.click();
      await fixture.whenStable();
      el.querySelector<HTMLButtonElement>('.confirm .danger')!.click();
      // Not whenStable(): it would wait for the POST this test is about to answer.
      TestBed.tick();
      return backend.expectOne(
        (r) => r.method === 'POST' && /\/api\/access-requests\/\d+\/revoke$/.test(r.url),
      );
    }

    /** Lets the revoke call finish; the page then reloads the list, which the test answers next. */
    async function settle() {
      await new Promise((r) => setTimeout(r));
      TestBed.tick();
    }

    const revokedNo12 = () => accessRequest('revoked', { id: 12 });

    it('offers Revoke on your own granted access only', async () => {
      const el = await render('alice');
      await answer(requestPage([accessRequest('approved'), accessRequest('pending')]));

      expect(revokeButton(el, 0)).toBeDefined();
      expect(revokeButton(el, 1)).toBeUndefined();
    });

    it("lets an approver revoke someone else's access", async () => {
      const el = await render('bob');
      await answer(requestPage([accessRequest('approved')]));

      expect(revokeButton(el, 0)).toBeDefined();
    });

    it('gives an auditor no action column', async () => {
      const el = await render('carol');
      await answer(requestPage([accessRequest('approved')]));

      expect(headers(el)).not.toContain('Action');
      expect(el.querySelector('tbody button')).toBeNull();
    });

    it('asks before revoking, and Cancel backs out without a call', async () => {
      const el = await render('alice');
      await answer(requestPage([accessRequest('approved')]));

      revokeButton(el, 0)!.click();
      await fixture.whenStable();
      expect(el.querySelector('.confirm')!.textContent).toContain('Revoke?');
      expect(el.querySelector('.confirm .danger')!.getAttribute('aria-label')).toBe(
        'Confirm: revoke access to payments-ledger',
      );

      el.querySelector<HTMLButtonElement>('.confirm .secondary')!.click();
      await fixture.whenStable();
      expect(el.querySelector('.confirm')).toBeNull();
      expect(revokeButton(el, 0)).toBeDefined();
    });

    it('confirms a revocation the target system accepted (200) and reloads the list', async () => {
      const el = await render('alice');
      await answer(requestPage([accessRequest('approved')]));

      (await confirmRevoke(el, 0)).flush(revokedNo12(), { status: 200, statusText: 'OK' });
      await settle();
      await answer(requestPage([revokedNo12()]));

      expect(el.querySelector('.notice.success')!.textContent).toContain(
        'Access to payments-ledger (#12) revoked.',
      );
      expect(revokeButton(el, 0)).toBeUndefined();
    });

    it('explains a 202: accepted, still waiting for the target system', async () => {
      const el = await render('alice');
      await answer(requestPage([accessRequest('approved')]));

      (await confirmRevoke(el, 0)).flush(accessRequest('revokePending', { id: 12 }), {
        status: 202,
        statusText: 'Accepted',
      });
      await settle();
      await answer(requestPage([accessRequest('revokePending', { id: 12 })]));

      const notice = el.querySelector('.notice.pending')!;
      expect(notice.getAttribute('role')).toBe('status');
      expect(notice.textContent).toContain("payments-ledger hasn't confirmed yet");
    });

    it("shows the server's reason when it refuses", async () => {
      const el = await render('alice');
      await answer(requestPage([accessRequest('approved')]));

      (await confirmRevoke(el, 0)).flush(problem('noEntitlement'), problemStatus('noEntitlement'));
      await settle();
      await answer(requestPage([accessRequest('approved')]));

      const notice = el.querySelector('.notice.error')!;
      expect(notice.getAttribute('role')).toBe('alert');
      expect(notice.textContent).toContain(problem('noEntitlement').detail);
    });

    it('refreshes the list while a revocation is pending, until it is confirmed', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        // Typed, so a renamed setting fails the type check instead of being silently ignored.
        const config: AppConfig = {
          ...environment,
          requests: { ...environment.requests, pendingRefreshRate: 1000 },
        };
        const el = await render('alice', config);
        await answer(requestPage([accessRequest('revokePending')]));

        // Not yet: the refresh interval comes from the config.
        await vi.advanceTimersByTimeAsync(900);
        TestBed.tick();
        backend.expectNone((r) => r.url === '/api/access-requests');

        await vi.advanceTimersByTimeAsync(100);
        TestBed.tick();
        await answer(requestPage([accessRequest('revoked', { id: 7 })]));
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
