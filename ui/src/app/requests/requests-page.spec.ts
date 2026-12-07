import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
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

  async function render(roles: Role[]) {
    await TestBed.configureTestingModule({
      imports: [RequestsPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: {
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
    expect(headers(el)).toEqual(['#', 'System', 'Role', 'Status', 'Created']);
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
});
