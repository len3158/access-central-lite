import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { Role } from '../auth/role';
import { AccessRequest, RequestPage, RequestStatus } from '../requests/requests.api';
import { ApprovalsPage } from './approvals-page';

function pending(id: number, requesterId: string): AccessRequest {
  return {
    id,
    requesterId,
    targetSystem: 'trade-reporting',
    roleRequested: 'READ_ONLY',
    justification: 'Covering pipeline reviews',
    status: RequestStatus.Pending,
    createdAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString(),
    decidedBy: null,
    decidedAt: null,
    entitlement: null,
  };
}

const page = (content: AccessRequest[], totalElements = content.length): RequestPage => ({
  content,
  page: 0,
  size: 20,
  totalElements,
});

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
        { provide: AuthService, useValue: { user: () => ({ username: 'bob', roles: [Role.Approver, Role.Requester] }) } },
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

  const rowText = (i: number) => el.querySelectorAll('tbody tr')[i].textContent!.replace(/\s+/g, ' ').trim();

  it('asks the server for pending requests only and lists them', async () => {
    await answer(page([pending(14, 'alice'), pending(15, 'bob')]));

    expect(el.querySelectorAll('tbody tr').length).toBe(2);
    expect(rowText(0)).toContain('alice');
    expect(rowText(0)).toContain('trade-reporting · READ_ONLY');
    expect(rowText(0)).toContain('Covering pipeline reviews');
    expect(rowText(0)).toContain('3 hours');
    expect(el.querySelector('.card-head .muted')!.textContent).toContain('2 pending');
  });

  it("marks the approver's own request instead of hiding it", async () => {
    await answer(page([pending(14, 'alice'), pending(15, 'bob')]));

    expect(rowText(0)).not.toContain('You');
    expect(rowText(1)).toContain('bob You');
  });

  it('says so when nothing is waiting', async () => {
    await answer(page([]));
    expect(el.textContent).toContain('Nothing is waiting for a decision.');
  });

  it('pages through a long queue', async () => {
    await answer(page([pending(1, 'alice')], 45));
    expect(el.querySelector('app-pager')!.textContent).toContain('Page 1 of 3');
  });
});
