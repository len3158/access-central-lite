import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { downstreamSwitch, problem, problemStatus } from '../../testing/fixtures';
import { DemoSwitch } from './demo-switch';

const URL = '/api/admin/downstream/fail-toggle';

describe('DemoSwitch', () => {
  let fixture: ComponentFixture<DemoSwitch>;
  let backend: HttpTestingController;
  let el: HTMLElement;
  let changes: boolean[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DemoSwitch],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DemoSwitch);
    changes = [];
    fixture.componentInstance.changed.subscribe((fail) => changes.push(fail));
    fixture.detectChanges();
    TestBed.tick();
    el = fixture.nativeElement;
  });

  afterEach(() => backend.verify());

  const toggle = () => el.querySelector<HTMLButtonElement>('[role=switch]');

  async function answerPosition(body: { fail: boolean }) {
    const req = backend.expectOne((r) => r.method === 'GET' && r.url === URL);
    req.flush(body);
    await fixture.whenStable();
  }

  async function click() {
    toggle()!.click();
    // Not whenStable(): it would wait for the POST this test is about to answer.
    TestBed.tick();
    return backend.expectOne((r) => r.method === 'POST' && r.url === URL);
  }

  async function settle() {
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
  }

  it("shows the server's current position", async () => {
    await answerPosition(downstreamSwitch('failing'));

    expect(toggle()!.getAttribute('aria-checked')).toBe('true');
    expect(el.textContent).toContain('Make downstream fail');
  });

  it('renders nothing when the demo switch is disabled on the server (404)', async () => {
    backend
      .expectOne(URL)
      .flush(problem('demoSwitchDisabled'), problemStatus('demoSwitchDisabled'));
    await fixture.whenStable();

    expect(toggle()).toBeNull();
    expect(el.textContent!.trim()).toBe('');
  });

  it('flips the switch, shows the new position and tells the page', async () => {
    await answerPosition(downstreamSwitch('working'));

    const req = await click();
    expect(req.request.body).toEqual({ fail: true });
    expect(toggle()!.disabled).toBe(true);
    req.flush(downstreamSwitch('failing'));
    await settle();

    expect(toggle()!.getAttribute('aria-checked')).toBe('true');
    expect(toggle()!.disabled).toBe(false);
    expect(changes).toEqual([true]);
  });

  it('keeps the old position and explains when the server refuses', async () => {
    await answerPosition(downstreamSwitch('working'));

    (await click()).flush(null, { status: 403, statusText: 'Forbidden' });
    await settle();

    expect(toggle()!.getAttribute('aria-checked')).toBe('false');
    expect(el.querySelector('[role=alert]')!.textContent).toContain('Only approvers');
    expect(changes).toEqual([]);
  });
});
