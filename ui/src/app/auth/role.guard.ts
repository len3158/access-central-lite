import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { Role } from './role';

/**
 * Lets the user through when they have one of the roles, otherwise back to the request list.
 * Navigation only: the server answers 403 to the wrong role whatever the UI shows.
 */
export function roleGuard(...roles: Role[]): CanActivateFn {
  return () => {
    const auth = inject(AuthService);
    return roles.some((role) => auth.hasRole(role)) ? true : inject(Router).createUrlTree(['/requests']);
  };
}
