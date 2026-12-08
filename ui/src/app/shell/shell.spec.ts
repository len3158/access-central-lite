import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { AuthService, Me } from '../auth/auth.service';
import { Role } from '../auth/role';
import { Shell } from './shell';

describe('Shell', () => {
  const user = signal<Me | null>(null);
  const logout = vi.fn();
  const fakeAuth = {
    user,
    logout,
    hasRole: (role: Role) => user()?.roles.includes(role) ?? false,
    seesEveryone: () => !!user()?.roles.some((r) => r === Role.Approver || r === Role.Auditor),
  };

  async function render(me: Me) {
    user.set(me);
    await TestBed.configureTestingModule({
      imports: [Shell],
      providers: [provideRouter([]), { provide: AuthService, useValue: fakeAuth }],
    }).compileComponents();
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const navLabels = (el: HTMLElement) => [...el.querySelectorAll('nav a')].map((a) => a.textContent!.trim());

  it('a requester sees only their own requests', async () => {
    const el = await render({ username: 'alice', roles: [Role.Requester] });

    expect(navLabels(el)).toEqual(['My requests']);
    expect(el.querySelector('.name')!.textContent).toBe('alice');
    expect(el.querySelector('.roles')!.textContent).toBe('REQUESTER');
  });

  it('approvers and auditors see all requests; only approvers get the approval queue', async () => {
    expect(navLabels(await render({ username: 'bob', roles: [Role.Approver, Role.Requester] }))).toEqual([
      'All requests',
      'Approval queue',
      'Revocations',
    ]);
    TestBed.resetTestingModule();
    expect(navLabels(await render({ username: 'carol', roles: [Role.Auditor] }))).toEqual([
      'All requests',
      'Revocations',
    ]);
  });

  it('sign out forgets the user and goes to /login', async () => {
    const el = await render({ username: 'alice', roles: [Role.Requester] });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    el.querySelector<HTMLButtonElement>('.who button')!.click();

    expect(logout).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/login');
  });
});
