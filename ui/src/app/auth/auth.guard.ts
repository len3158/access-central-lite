import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Sends a signed-out user to /login. This is navigation, not security:
 * the server checks the credentials and roles on every call regardless.
 */
export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.signedIn() ? true : inject(Router).createUrlTree(['/login']);
};
