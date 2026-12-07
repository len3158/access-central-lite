import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { Role } from '../auth/role';
import { RequestForm, Submitted } from './request-form';
import { AccessRequest, RequestStatus } from './requests.api';

const SAVED: AccessRequest = {
  id: 14,
  requesterId: 'alice',
  targetSystem: 'trade-reporting',
  roleRequested: 'READ_ONLY',
  justification: 'year-end reports',
  status: RequestStatus.Pending,
  createdAt: '2026-12-07T10:00:00Z',
  decidedBy: null,
  decidedAt: null,
  entitlement: null,
};

describe('RequestForm', () => {
  let fixture: ComponentFixture<RequestForm>;
  let backend: HttpTestingController;
  let el: HTMLElement;
  let submitted: Submitted[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RequestForm],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { user: () => ({ username: 'alice', roles: [Role.Requester] }) } },
      ],
    }).compileComponents();
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RequestForm);
    submitted = [];
    fixture.componentInstance.submitted.subscribe((s) => submitted.push(s));
    fixture.detectChanges();
    TestBed.tick();
    backend.expectOne('/api/systems').flush(['payments-ledger', 'trade-reporting']);
    await fixture.whenStable();
    el = fixture.nativeElement;
  });

  afterEach(() => backend.verify());

  async function fill(system: string, role: string, justification: string) {
    const select = el.querySelector<HTMLSelectElement>('select')!;
    select.value = system;
    select.dispatchEvent(new Event('change'));
    type('input[name=roleRequested]', role);
    type('textarea', justification);
    await fixture.whenStable();
  }

  function type(selector: string, value: string) {
    const field = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
  }

  async function submit(): Promise<TestRequest> {
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    return backend.expectOne((r) => r.method === 'POST' && r.url === '/api/access-requests');
  }

  async function settle() {
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
  }

  const button = () => el.querySelector<HTMLButtonElement>('button[type=submit]')!;

  it('offers the systems from the server', () => {
    const options = [...el.querySelectorAll('option')].map((o) => o.textContent!.trim());
    expect(options).toEqual(['Choose a system', 'payments-ledger', 'trade-reporting']);
  });

  it('stays disabled until every field is filled', async () => {
    expect(button().disabled).toBe(true);
    await fill('trade-reporting', 'READ_ONLY', '');
    expect(button().disabled).toBe(true);
    await fill('trade-reporting', 'READ_ONLY', 'year-end reports');
    expect(button().disabled).toBe(false);
  });

  it('sends the signed-in user, the fields and a UUID key, then clears the form', async () => {
    await fill('trade-reporting', ' READ_ONLY ', 'year-end reports');

    const req = await submit();
    expect(req.request.body).toEqual({
      requesterId: 'alice',
      targetSystem: 'trade-reporting',
      roleRequested: 'READ_ONLY',
      justification: 'year-end reports',
    });
    const key = req.request.headers.get('Idempotency-Key')!;
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    req.flush(SAVED, { status: 201, statusText: 'Created' });
    await settle();

    expect(submitted).toEqual([{ request: SAVED, created: true }]);
    expect(el.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('');
    expect(el.textContent).not.toContain(key.slice(0, 8));
  });

  it('reports a replay (200) as not created', async () => {
    await fill('trade-reporting', 'READ_ONLY', 'year-end reports');
    (await submit()).flush(SAVED, { status: 200, statusText: 'OK' });
    await settle();

    expect(submitted).toEqual([{ request: SAVED, created: false }]);
  });

  it('keeps the same key for a retry after the reply was lost', async () => {
    await fill('trade-reporting', 'READ_ONLY', 'year-end reports');
    const first = await submit();
    const key = first.request.headers.get('Idempotency-Key');
    first.error(new ProgressEvent('error'));
    await settle();

    expect(el.querySelector('[role=alert]')!.textContent).toContain('Submitting again is safe');
    expect(button().textContent!.trim()).toBe('Submit again');

    const retry = await submit();
    expect(retry.request.headers.get('Idempotency-Key')).toBe(key);
    retry.flush(SAVED, { status: 200, statusText: 'OK' });
    await settle();
    expect(submitted[0].created).toBe(false);
  });

  it('makes a new key when a field is edited, because it is now a different request', async () => {
    await fill('trade-reporting', 'READ_ONLY', 'year-end reports');
    const first = await submit();
    const key = first.request.headers.get('Idempotency-Key');
    first.flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();

    await fill('trade-reporting', 'READ_ONLY', 'year-end and audit reports');
    const second = await submit();
    expect(second.request.headers.get('Idempotency-Key')).not.toBe(key);
    second.flush(SAVED, { status: 201, statusText: 'Created' });
    await settle();
  });

  it("shows the server's reason when it refuses the request", async () => {
    await fill('payments-ledger', 'ADMIN', 'please');
    (await submit()).flush(
      { status: 400, detail: 'Unknown targetSystem. Known: [payments-ledger, trade-reporting]' },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();

    expect(el.querySelector('[role=alert]')!.textContent).toContain('Unknown targetSystem');
    expect(el.textContent).not.toContain('Submitting again is safe');
    expect(submitted).toEqual([]);
  });
});
