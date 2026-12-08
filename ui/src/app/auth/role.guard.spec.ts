import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { AuthService } from './auth.service';
import { Role } from './role';
import { roleGuard } from './role.guard';

describe('roleGuard', () => {
  function run(roles: Role[], ...required: Role[]) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { hasRole: (r: Role) => roles.includes(r) } },
      ],
    });
    return TestBed.runInInjectionContext(() => roleGuard(...required)({} as never, {} as never));
  }

  it('lets a user with the role through', () => {
    expect(run([Role.Approver, Role.Requester], Role.Approver)).toBe(true);
  });

  it('accepts any of several roles', () => {
    expect(run([Role.Auditor], Role.Approver, Role.Auditor)).toBe(true);
  });

  it('sends anyone else back to the request list', () => {
    const result = run([Role.Requester], Role.Approver);
    expect(result).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/requests');
  });
});
