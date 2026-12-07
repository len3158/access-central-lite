import { HttpErrorResponse, HttpInterceptorFn, HttpStatusCode } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { APP_CONFIG } from '../app-config';
import { AuthService } from './auth.service';

/**
 * Applies to calls to our own API only, never to other hosts:
 * - X-Requested-With: XMLHttpRequest makes Spring answer a 401 without WWW-Authenticate,
 *   so the browser does not pop up its own login dialog.
 * - Authorization: the stored credentials, unless the request already carries one (the login check).
 * A 401 on a signed-in call means the credentials stopped working (for example the user was
 * disabled in the directory): sign out and go back to the login screen.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(`${inject(APP_CONFIG).api.baseUrl}/`)) {
    return next(req);
  }
  const auth = inject(AuthService);
  const router = inject(Router);

  let headers = req.headers.set('X-Requested-With', 'XMLHttpRequest');
  const stored = auth.authorization();
  const usesStored = stored !== null && !headers.has('Authorization');
  if (usesStored) {
    headers = headers.set('Authorization', stored);
  }

  return next(req.clone({ headers })).pipe(
    catchError((err: unknown) => {
      if (usesStored && err instanceof HttpErrorResponse && err.status === HttpStatusCode.Unauthorized) {
        auth.logout();
        router.navigateByUrl('/login');
      }
      return throwError(() => err);
    }),
  );
};
