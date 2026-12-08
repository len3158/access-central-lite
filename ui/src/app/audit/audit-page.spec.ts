import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { auditEntry, auditPage } from '../../testing/fixtures';
import { AuditPage as AuditLogPage } from './audit.api';
import { AuditPage } from './audit-page';

describe('AuditPage', () => {
  let fixture: ComponentFixture<AuditPage>;
  let backend: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AuditPage],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AuditPage);
    fixture.detectChanges();
    TestBed.tick();
    el = fixture.nativeElement;
  });

  afterEach(() => backend.verify());

  async function answer(body: AuditLogPage, expectedPage = 0) {
    const req = backend.expectOne((r) => r.url === '/api/audit-log');
    expect(req.request.params.get('page')).toBe(String(expectedPage));
    expect(req.request.params.get('size')).toBe('50');
    req.flush(body);
    await fixture.whenStable();
  }

  const rows = () => [...el.querySelectorAll('tbody tr')];
  const cell = (row: number, col: number) =>
    rows()[row].querySelectorAll('td')[col].textContent!.trim();

  it('lists entries newest first, with readable entity labels', async () => {
    await answer(
      auditPage([auditEntry('requestCreated'), auditEntry('approved'), auditEntry('escalated')]),
    );

    expect(cell(0, 2)).toBe('ESCALATED');
    expect(cell(0, 3)).toBe('Entitlement #4');
    expect(cell(2, 2)).toBe('REQUEST_CREATED');
    expect(cell(2, 3)).toBe('Request #14');
    expect(cell(2, 4)).toBe(auditEntry('requestCreated').details);
    expect(el.querySelector('.card-head .muted')!.textContent).toContain(
      '3 entries · newest first',
    );
  });

  it('colours actions by what they mean', async () => {
    await answer(
      auditPage([auditEntry('approved'), auditEntry('revokeFailed'), auditEntry('escalated')]),
    );

    const tones = rows().map((r) =>
      r.querySelector('.action')!.className.replace('action', '').trim(),
    );
    expect(tones).toEqual(['alarm', 'failure', 'request']);
  });

  it('shows background jobs apart from people', async () => {
    await answer(auditPage([auditEntry('approved'), auditEntry('escalated')]));

    expect(rows()[0].querySelectorAll('td')[1].classList).toContain('muted'); // system:reconciliation
    expect(rows()[1].querySelectorAll('td')[1].classList).toContain('strong'); // bob
  });

  it('says it is read-only and offers no way to change anything', async () => {
    await answer(auditPage([auditEntry('approved')]));

    expect(el.textContent).toContain('Read-only: auditors change nothing');
    expect(el.querySelector('tbody button')).toBeNull();
  });

  it('opens on the last page, where the newest entries are', async () => {
    // 120 entries at 50 a page: pages 0, 1, 2. The first answer is page 0; the screen then asks for page 2.
    // Not answer() here: its whenStable() would wait for that second call too.
    backend
      .expectOne((r) => r.url === '/api/audit-log')
      .flush(auditPage([auditEntry('requestCreated')], 120));
    await new Promise((r) => setTimeout(r));
    TestBed.tick();
    await answer(auditPage([auditEntry('escalated')], 120, 2), 2);

    expect(el.querySelector('app-pager')!.textContent).toContain('Page 3 of 3');
    expect(cell(0, 2)).toBe('ESCALATED');
  });

  it('fetches a one-page log only once', async () => {
    await answer(auditPage([auditEntry('approved')]));
    TestBed.tick();
    backend.expectNone((r) => r.url === '/api/audit-log');
  });

  it('says so when nothing has been recorded', async () => {
    await answer(auditPage([]));
    expect(el.textContent).toContain('Nothing has been recorded yet.');
  });
});
