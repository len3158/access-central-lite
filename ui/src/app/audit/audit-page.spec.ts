import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { allByTestId, byTestId, textAt } from '../../testing/dom';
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

  async function answer(
    body: AuditLogPage,
    expectedPage = 0,
    expectedActions: string | null = null,
  ) {
    const req = backend.expectOne((r) => r.url === '/api/audit-log');
    expect(req.request.params.get('page')).toBe(String(expectedPage));
    expect(req.request.params.get('size')).toBe('50');
    expect(req.request.params.get('actions')).toBe(expectedActions);
    req.flush(body);
    await fixture.whenStable();
  }

  /** Lets a signal change reach the resource, without waiting on the request it starts. */
  async function settle() {
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    TestBed.tick();
  }

  const $ = (testId: string, root: ParentNode = el) => byTestId(root, testId);
  const entries = () => allByTestId(el, 'entry');
  const field = (entry: number, testId: string) => textAt(entries()[entry], testId);

  it('lists entries newest first, with readable entity labels', async () => {
    await answer(
      auditPage([auditEntry('requestCreated'), auditEntry('approved'), auditEntry('escalated')]),
    );

    expect(field(0, 'action')).toBe('ESCALATED');
    expect(field(0, 'entity')).toBe('Entitlement #4');
    expect(field(2, 'action')).toBe('REQUEST_CREATED');
    expect(field(2, 'entity')).toBe('Request #14');
    expect(field(2, 'details')).toBe(auditEntry('requestCreated').details);
    expect($('count').textContent).toContain('3 entries · newest first');
  });

  it('colours actions by what they mean', async () => {
    await answer(
      auditPage([auditEntry('approved'), auditEntry('revokeFailed'), auditEntry('escalated')]),
    );

    const tones = entries().map((e) => $('action', e).className.replace('action', '').trim());
    expect(tones).toEqual(['alarm', 'failure', 'request']);
  });

  it('shows background jobs apart from people', async () => {
    await answer(auditPage([auditEntry('approved'), auditEntry('escalated')]));

    expect($('actor', entries()[0]).classList).toContain('muted'); // system:reconciliation
    expect($('actor', entries()[1]).classList).toContain('strong'); // bob
  });

  it('says it is read-only and offers no way to change anything', async () => {
    await answer(auditPage([auditEntry('approved')]));

    expect($('read-only').textContent).toContain('Read-only: auditors change nothing');
    expect(el.querySelector('[data-testid="entry"] button')).toBeNull();
  });

  it('opens on the last page, where the newest entries are', async () => {
    // 120 entries at 50 a page: pages 0, 1, 2. The first answer is page 0; the screen then asks for page 2.
    // Not answer() here: its whenStable() would wait for that second call too.
    backend
      .expectOne((r) => r.url === '/api/audit-log')
      .flush(auditPage([auditEntry('requestCreated')], 120));
    await settle();
    await answer(auditPage([auditEntry('escalated')], 120, 2), 2);

    expect(el.querySelector('app-pager')!.textContent).toContain('Page 3 of 3');
    expect(field(0, 'action')).toBe('ESCALATED');
  });

  it('fetches a one-page log only once', async () => {
    await answer(auditPage([auditEntry('approved')]));
    TestBed.tick();
    backend.expectNone((r) => r.url === '/api/audit-log');
  });

  it('says so when nothing has been recorded', async () => {
    await answer(auditPage([]));
    expect($('empty').textContent).toContain('Nothing has been recorded yet.');
  });

  describe('filters', () => {
    const pressed = () =>
      [...el.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent!.trim());

    it('starts on All', async () => {
      await answer(auditPage([auditEntry('approved')]));
      expect(pressed()).toEqual(['All']);
    });

    it('asks the server for the actions in the chosen group', async () => {
      await answer(auditPage([auditEntry('approved')]));

      $('filter-escalations').click();
      await settle();
      await answer(auditPage([auditEntry('escalated')]), 0, 'RECONCILIATION_FLAGGED,ESCALATED');

      expect(pressed()).toEqual(['Escalations']);
      expect(entries().map((_, i) => field(i, 'action'))).toEqual(['ESCALATED']);
    });

    it('sends every revocation action, failures included', async () => {
      await answer(auditPage([]));

      $('filter-revocations').click();
      await settle();
      await answer(
        auditPage([auditEntry('revokeFailed')]),
        0,
        'REVOKE_REQUESTED,REVOKE_FAILED,REVOKE_RETRIED,REVOKE_COMPLETED',
      );
    });

    it('opens a filtered log on its own newest page', async () => {
      // The whole log is 3 pages; we're on its last one.
      backend
        .expectOne((r) => r.url === '/api/audit-log')
        .flush(auditPage([auditEntry('requestCreated')], 120));
      await settle();
      await answer(auditPage([auditEntry('escalated')], 120, 2), 2);

      // Requests alone fill 2 pages: start again from the first, then jump to page 1.
      $('filter-requests').click();
      await settle();
      backend
        .expectOne((r) => r.params.get('actions') !== null && r.params.get('page') === '0')
        .flush(auditPage([auditEntry('requestCreated')], 60));
      await settle();
      await answer(
        auditPage([auditEntry('approved')], 60, 1),
        1,
        'REQUEST_CREATED,APPROVED,REJECTED,PROVISIONED',
      );

      expect(el.querySelector('app-pager')!.textContent).toContain('Page 2 of 2');
      expect(field(0, 'action')).toBe('APPROVED');
    });

    it('goes back to the whole log on All', async () => {
      await answer(auditPage([auditEntry('approved')]));
      $('filter-escalations').click();
      await settle();
      await answer(auditPage([]), 0, 'RECONCILIATION_FLAGGED,ESCALATED');

      $('filter-all').click();
      await settle();
      await answer(auditPage([auditEntry('approved')]));

      expect(pressed()).toEqual(['All']);
    });

    it('says when nothing of that kind has happened', async () => {
      await answer(auditPage([auditEntry('approved')]));
      $('filter-escalations').click();
      await settle();
      await answer(auditPage([]), 0, 'RECONCILIATION_FLAGGED,ESCALATED');

      expect($('empty').textContent).toContain('No entries of this kind.');
    });

    it('does nothing when the active filter is pressed again', async () => {
      await answer(auditPage([auditEntry('approved')]));
      $('filter-all').click();
      await settle();
      backend.expectNone((r) => r.url === '/api/audit-log');
    });
  });
});
