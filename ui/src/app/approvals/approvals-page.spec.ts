import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { AccessRequest, RequestPage, RequestStatus } from '../requests/requests.api';
import { accessRequest, me, problem, problemStatus, requestPage } from '../../testing/fixtures';
import { allByTestId, textAt } from '../../testing/dom';
import { ApprovalsPage } from './approvals-page';

/** The pending fixture, filed by someone three hours ago (the Waiting column is relative to now). */
function pending(id: number, requesterId: string): AccessRequest {
  return accessRequest('pending', {
    id,
    requesterId,
    createdAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString(),
  });
}

const page = (content: AccessRequest[], totalElements = content.length): RequestPage =>
  requestPage(content, totalElements);

describe('ApprovalsPage', () => {
  let fixture: ComponentFixture<ApprovalsPage>;
  let backend: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ApprovalsPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { user: () => me('bob') } },
      ],
    }).compileComponents();
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ApprovalsPage);
    fixture.detectChanges();
    TestBed.tick();
    el = fixture.nativeElement;
  });

  afterEach(() => backend.verify());

  async function answer(body: RequestPage) {
    const req = backend.expectOne((r) => r.url === '/api/access-requests');
    expect(req.request.params.get('status')).toBe('PENDING');
    expect(req.request.params.get('page')).toBe('0');
    req.flush(body);
    await fixture.whenStable();
  }

  const rows = () => allByTestId(el, 'request');
  const field = (i: number, testId: string) => textAt(rows()[i], testId);

  it('asks the server for pending requests only and lists them', async () => {
    await answer(page([pending(14, 'alice'), pending(15, 'bob')]));

    expect(rows().length).toBe(2);
    expect(field(0, 'requester')).toBe('alice');
    expect(field(0, 'access')).toBe('trade-reporting · READ_ONLY');
    expect(field(0, 'justification')).toBe(accessRequest('pending').justification);
    expect(field(0, 'waiting')).toContain('3 hours');
    expect(textAt(el, 'count')).toContain('2 pending');
  });

  it("marks the approver's own request instead of hiding it", async () => {
    await answer(page([pending(14, 'alice'), pending(15, 'bob')]));

    expect(field(0, 'requester')).toBe('alice');
    expect(field(1, 'requester')).toBe('bob You');
  });

  it('says so when nothing is waiting', async () => {
    await answer(page([]));
    expect(textAt(el, 'empty')).toBe('Nothing is waiting for a decision.');
  });

  it('pages through a long queue', async () => {
    await answer(page([pending(1, 'alice')], 45));
    expect(el.querySelector('app-pager')!.textContent).toContain('Page 1 of 3');
  });

  describe('approve', () => {
    const approveButton = (row: number) =>
      rows()[row].querySelector<HTMLButtonElement>('.approve')!;

    async function clickApprove(row: number) {
      approveButton(row).click();
      // Not whenStable(): it would wait for the POST this test is about to answer.
      TestBed.tick();
      return backend.expectOne((r) => r.method === 'POST' && r.url.endsWith('/approve'));
    }

    async function settle() {
      await new Promise((r) => setTimeout(r));
      TestBed.tick();
    }

    it('approves, says what was granted and refreshes the queue', async () => {
      await answer(page([pending(14, 'alice')]));

      const req = await clickApprove(0);
      expect(req.request.url).toBe('/api/access-requests/14/approve');
      expect(approveButton(0).disabled).toBe(true);
      expect(approveButton(0).textContent!.trim()).toBe('Approving…');

      req.flush({ ...pending(14, 'alice'), status: RequestStatus.Approved, decidedBy: 'bob' });
      await settle();
      await answer(page([]));

      expect(el.querySelector('.notice.success')!.textContent).toContain(
        'Approved #14: alice now has READ_ONLY on trade-reporting.',
      );
      expect(textAt(el, 'empty')).toBe('Nothing is waiting for a decision.');
    });

    it('says when another approver got there first (a duplicate approval is a 200, not an error)', async () => {
      await answer(page([pending(14, 'alice')]));

      (await clickApprove(0)).flush({
        ...pending(14, 'alice'),
        status: RequestStatus.Approved,
        decidedBy: 'dana',
      });
      await settle();
      await answer(page([]));

      expect(el.querySelector('.notice.success')!.textContent).toContain(
        '#14 was already approved by dana',
      );
    });

    it("shows the server's separation-of-duties refusal on your own request", async () => {
      await answer(page([pending(15, 'bob')]));

      (await clickApprove(0)).flush(
        problem('separationOfDuties'),
        problemStatus('separationOfDuties'),
      );
      await settle();
      await answer(page([pending(15, 'bob')]));

      const notice = el.querySelector('.notice.error')!;
      expect(notice.getAttribute('role')).toBe('alert');
      expect(notice.textContent).toContain(
        'Separation of duties: you cannot decide your own request',
      );
      expect(approveButton(0).disabled).toBe(false);
    });
  });

  describe('reject', () => {
    const row = (i: number) => rows()[i];
    const button = (i: number, text: string) =>
      [...row(i).querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent!.trim() === text,
      )!;

    async function openForm(i: number) {
      button(i, 'Reject').click();
      await fixture.whenStable();
    }

    async function typeReason(i: number, reason: string) {
      const box = row(i).querySelector('textarea')!;
      box.value = reason;
      box.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    }

    async function confirm(i: number) {
      button(i, 'Confirm reject').click();
      // Not whenStable(): it would wait for the POST this test is about to answer.
      TestBed.tick();
      return backend.expectOne((r) => r.method === 'POST' && r.url.endsWith('/reject'));
    }

    async function settle() {
      await new Promise((r) => setTimeout(r));
      TestBed.tick();
    }

    it('opens a reason box in the row and Cancel closes it without a call', async () => {
      await answer(page([pending(14, 'alice')]));

      await openForm(0);
      expect(row(0).querySelector('label')!.textContent).toContain('Reason for rejecting #14');
      expect(row(0).querySelector('textarea')!.maxLength).toBe(500);

      button(0, 'Cancel').click();
      await fixture.whenStable();
      expect(row(0).querySelector('textarea')).toBeNull();
    });

    it('needs a reason that is not blank', async () => {
      await answer(page([pending(14, 'alice')]));
      await openForm(0);

      expect(button(0, 'Confirm reject').disabled).toBe(true);
      await typeReason(0, '   ');
      expect(button(0, 'Confirm reject').disabled).toBe(true);
      await typeReason(0, 'No business need');
      expect(button(0, 'Confirm reject').disabled).toBe(false);
    });

    it('sends the trimmed reason, confirms and refreshes the queue', async () => {
      await answer(page([pending(14, 'alice')]));
      await openForm(0);
      await typeReason(0, '  Write access is not needed for dashboards  ');

      const req = await confirm(0);
      expect(req.request.url).toBe('/api/access-requests/14/reject');
      expect(req.request.body).toEqual({ reason: 'Write access is not needed for dashboards' });
      req.flush({ ...pending(14, 'alice'), status: RequestStatus.Rejected, decidedBy: 'bob' });
      await settle();
      await answer(page([]));

      expect(el.querySelector('.notice.success')!.textContent).toContain(
        'Rejected #14 from alice.',
      );
    });

    it("keeps the form open and shows the server's reason when it refuses", async () => {
      await answer(page([pending(14, 'alice')]));
      await openForm(0);
      await typeReason(0, 'Too late');

      (await confirm(0)).flush(problem('alreadyApproved'), problemStatus('alreadyApproved'));
      await settle();
      await answer(page([pending(14, 'alice')]));

      expect(el.querySelector('.notice.error')!.textContent).toContain(
        'already approved; revoke it instead',
      );
      expect(row(0).querySelector('textarea')!.value).toBe('Too late');
    });
  });
});
