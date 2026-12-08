import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { APP_CONFIG } from '../app-config';
import { AuthService } from '../auth/auth.service';
import { environment } from '../../environments/environment.development';
import { Role } from '../auth/role';
import { Login } from './login';

describe('Login', () => {
  const login = vi.fn();

  beforeEach(async () => {
    login.mockReset();
    await TestBed.configureTestingModule({
      imports: [Login],
      providers: [provideRouter([]), { provide: AuthService, useValue: { login } }],
    }).compileComponents();
  });

  async function render() {
    const fixture = TestBed.createComponent(Login);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  async function submit(fixture: Awaited<ReturnType<typeof render>>['fixture']) {
    (fixture.nativeElement as HTMLElement).querySelector('form')!.dispatchEvent(new Event('submit'));
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
  }

  it('shows no demo shortcuts and fills in nothing when the config has no demo', async () => {
    TestBed.overrideProvider(APP_CONFIG, { useValue: { ...environment, demo: null } });
    const { el } = await render();

    expect(el.querySelector('.demo')).toBeNull();
    expect(el.querySelector<HTMLInputElement>('input[name=username]')!.value).toBe('');
    expect(el.querySelector<HTMLInputElement>('input[name=password]')!.value).toBe('');
    expect(el.textContent).not.toContain('share the password');
  });

  it('picking a demo user fills in the username', async () => {
    const { fixture, el } = await render();

    const bob = [...el.querySelectorAll<HTMLButtonElement>('.demo-user')].find((b) => b.textContent!.includes('bob'))!;
    bob.click();
    await fixture.whenStable();

    expect(el.querySelector<HTMLInputElement>('input[name=username]')!.value).toBe('bob');
    expect(bob.getAttribute('aria-pressed')).toBe('true');
  });

  it('signs in and goes to the home page', async () => {
    login.mockResolvedValue({ username: 'alice', roles: [Role.Requester] });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const { fixture } = await render();

    await submit(fixture);

    expect(login).toHaveBeenCalledWith('alice', 'demo-password');
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('says the credentials are wrong on a 401 and stays on the page', async () => {
    login.mockRejectedValue(new HttpErrorResponse({ status: 401 }));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const { fixture, el } = await render();

    await submit(fixture);

    expect(el.querySelector('[role=alert]')!.textContent).toContain('Wrong username or password');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('says the server is unreachable on any other failure', async () => {
    login.mockRejectedValue(new HttpErrorResponse({ status: 0 }));
    const { fixture, el } = await render();

    await submit(fixture);

    expect(el.querySelector('[role=alert]')!.textContent).toContain("Can't reach the server");
  });
});
