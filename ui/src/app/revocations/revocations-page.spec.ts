import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { APP_CONFIG, AppConfig } from '../app-config';
import { environment } from '../../environments/environment.development';
import { AuthService } from '../auth/auth.service';
import { Role } from '../auth/role';
import { UserFixture, downstreamSwitch, me, pendingRevocation } from '../../testing/fixtures';
import { PendingRevocation } from './revocations.api';
import { RevocationsPage } from './revocations-page';

const retrying = pendingRevocation('retrying');
const escalated = pendingRevocation('escalated');

describe('RevocationsPage', () => {
  let fixture: ComponentFixture<RevocationsPage>;
  let backend: HttpTestingController;
  let el: HTMLElement;

  async function render(config: AppConfig = environment, user: UserFixture = 'carol') {
    const { roles } = me(user);
    await TestBed.configureTestingModule({
      imports: [RevocationsPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: config },
        { provide: AuthService, useValue: { hasRole: (r: Role) => roles.includes(r) } },
      ],
    }).compileComponents();
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RevocationsPage);
    fixture.detectChanges();
    TestBed.tick();
    el = fixture.nativeElement;
  }

  async function answer(body: PendingRevocation[]) {
    backend.expectOne('/api/reconciliation/pending').flush(body);
    await fixture.whenStable();
  }

  afterEach(() => backend.verify());

  const tiles = () => [...el.querySelectorAll('.tile-value')].map((t) => t.textContent!.trim());
  const rowText = (i: number) =>
    el.querySelectorAll('tbody tr')[i].textContent!.replace(/\s+/g, ' ').trim();

  it('counts pending, retrying and escalated revocations', async () => {
    await render();
    await answer([retrying, escalated]);

    expect(tiles()).toEqual(['2', '1', '1']);
    expect(el.querySelector('.tile.alarm')).not.toBeNull();
  });

  it('shows where each revocation stands', async () => {
    await render();
    await answer([retrying, escalated]);

    expect(rowText(0)).toContain('#7');
    expect(rowText(0)).toContain('payments-ledger · READ_ONLY');
    expect(rowText(0)).toContain(retrying.lastError!);
    expect(el.querySelectorAll('tbody tr')[0].querySelector('.badge.retrying')!.textContent).toBe(
      'Retrying',
    );

    expect(rowText(1)).toContain('—'); // no next attempt
    expect(el.querySelectorAll('tbody tr')[1].querySelector('.badge.escalated')!.textContent).toBe(
      'Escalated',
    );
  });

  it('says so when nothing is pending, without an alarm', async () => {
    await render();
    await answer([]);

    expect(el.textContent).toContain('every revocation has been confirmed');
    expect(el.querySelector('.tile.alarm')).toBeNull();
  });

  it('refreshes on the interval from the config', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await render({ ...environment, revocations: { refreshRate: 2000 } });
      await answer([retrying]);
      expect(el.querySelector('.live')!.textContent).toContain('Refreshing every 2 s');

      await vi.advanceTimersByTimeAsync(1900);
      TestBed.tick();
      backend.expectNone('/api/reconciliation/pending');

      await vi.advanceTimersByTimeAsync(100);
      TestBed.tick();
      await answer([]);
      expect(tiles()).toEqual(['0', '0', '0']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the demo switch to an approver', async () => {
    await render(environment, 'bob');
    backend.expectOne('/api/reconciliation/pending').flush([]);
    // The switch sits among the summary tiles, so it asks for its position once the list has loaded.
    // Not answer(): its whenStable() would wait for that call too.
    await new Promise((r) => setTimeout(r));
    TestBed.tick();
    backend.expectOne('/api/admin/downstream/fail-toggle').flush(downstreamSwitch('working'));
    await fixture.whenStable();

    expect(el.querySelector('app-demo-switch [role=switch]')).not.toBeNull();
  });

  it('gives an auditor no demo switch and asks the server nothing about it', async () => {
    await render(environment, 'carol');
    await answer([]);

    expect(el.querySelector('app-demo-switch')).toBeNull();
    backend.expectNone('/api/admin/downstream/fail-toggle');
  });

  describe('retry now', () => {
    /** Signs in as bob and answers both calls: the list, then the demo switch's position. */
    async function renderAsApprover(list: PendingRevocation[]) {
      await render(environment, 'bob');
      backend.expectOne('/api/reconciliation/pending').flush(list);
      await new Promise((r) => setTimeout(r));
      TestBed.tick();
      backend.expectOne('/api/admin/downstream/fail-toggle').flush(downstreamSwitch('working'));
      await fixture.whenStable();
    }

    const retryButton = (row: number) =>
      el.querySelectorAll('tbody tr')[row].querySelector<HTMLButtonElement>('td.actions button');

    async function clickRetry(row: number) {
      retryButton(row)!.click();
      // Not whenStable(): it would wait for the POST this test is about to answer.
      TestBed.tick();
      return backend.expectOne((r) => r.method === 'POST' && r.url.endsWith('/revoke'));
    }

    async function settle() {
      await new Promise((r) => setTimeout(r));
      TestBed.tick();
    }

    it('is offered only where no automatic retry is scheduled', async () => {
      await renderAsApprover([
        retrying,
        pendingRevocation('awaitingEscalation', { requestId: 9 }),
        escalated,
      ]);

      expect(retryButton(0)).toBeNull();
      expect(retryButton(1)!.textContent!.trim()).toBe('Retry now');
      expect(retryButton(2)!.textContent!.trim()).toBe('Retry now');
    });

    it('is not offered to an auditor', async () => {
      await render(environment, 'carol');
      await answer([escalated]);

      expect(el.querySelector('td.actions')).toBeNull();
      expect([...el.querySelectorAll('th')].map((th) => th.textContent!.trim())).not.toContain(
        'Action',
      );
    });

    it('reports a confirmed revocation (200) and refreshes the list', async () => {
      await renderAsApprover([escalated]);

      const req = await clickRetry(0);
      expect(req.request.url).toBe(`/api/access-requests/${escalated.requestId}/revoke`);
      expect(retryButton(0)!.disabled).toBe(true);
      req.flush(null, { status: 200, statusText: 'OK' });
      await settle();
      await answer([]);

      expect(el.querySelector('.notice.success')!.textContent).toContain(
        `${escalated.targetSystem} confirmed: ${escalated.userId} no longer has ${escalated.role}`,
      );
    });

    it('says plainly when the target system still did not confirm (202)', async () => {
      await renderAsApprover([escalated]);

      (await clickRetry(0)).flush(null, { status: 202, statusText: 'Accepted' });
      await settle();
      await answer([escalated]);

      const notice = el.querySelector('.notice.error')!;
      expect(notice.getAttribute('role')).toBe('alert');
      expect(notice.textContent).toContain(`${escalated.targetSystem} still didn't confirm`);
      expect(notice.textContent).toContain(`${escalated.userId} may still have ${escalated.role}`);
      expect(retryButton(0)!.disabled).toBe(false);
    });
  });
});
