import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { authGuard } from './auth.guard';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { Role } from './role';
import { me } from '../../testing/fixtures';

const BOB = 'Basic ' + btoa('bob:demo-password');

describe('auth', () => {
  let auth: AuthService;
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  async function signInAsBob(): Promise<void> {
    const done = auth.login('bob', 'demo-password');
    backend.expectOne('/api/me').flush(me('bob'));
    await done;
  }

  describe('login', () => {
    it('keeps the user and roles when the server accepts the credentials', async () => {
      const done = auth.login('bob', 'demo-password');

      const req = backend.expectOne('/api/me');
      expect(req.request.headers.get('Authorization')).toBe(BOB);
      req.flush(me('bob'));
      await done;

      expect(auth.signedIn()).toBe(true);
      expect(auth.user()?.username).toBe('bob');
      expect(auth.hasRole(Role.Approver)).toBe(true);
      expect(auth.hasRole(Role.Auditor)).toBe(false);
      expect(auth.authorization()).toBe(BOB);
    });

    it('stores nothing when the server answers 401', async () => {
      const done = auth.login('alice', 'wrong');
      backend.expectOne('/api/me').flush(null, { status: 401, statusText: 'Unauthorized' });

      await expect(done).rejects.toBeInstanceOf(HttpErrorResponse);
      expect(auth.signedIn()).toBe(false);
      expect(auth.authorization()).toBeNull();
    });

    it('encodes non-ASCII passwords as UTF-8 instead of throwing', async () => {
      const done = auth.login('alice', 'pässwörd');
      const req = backend.expectOne('/api/me');
      const decoded = new TextDecoder().decode(
        Uint8Array.from(atob(req.request.headers.get('Authorization')!.slice(6)), (c) =>
          c.charCodeAt(0),
        ),
      );
      expect(decoded).toBe('alice:pässwörd');
      req.flush(null, { status: 401, statusText: 'Unauthorized' });
      await expect(done).rejects.toBeTruthy();
    });

    it('logout forgets the credentials', async () => {
      await signInAsBob();
      auth.logout();
      expect(auth.signedIn()).toBe(false);
      expect(auth.authorization()).toBeNull();
    });
  });

  describe('interceptor', () => {
    it('adds the stored credentials and X-Requested-With to API calls', async () => {
      await signInAsBob();

      http.get('/api/access-requests').subscribe();

      const req = backend.expectOne('/api/access-requests');
      expect(req.request.headers.get('Authorization')).toBe(BOB);
      expect(req.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
      req.flush({});
    });

    it('marks API calls as scripted even when signed out', () => {
      // The 401 is the expected answer here; swallow it so it isn't reported as an unhandled error.
      http.get('/api/me').subscribe({ error: () => undefined });

      const req = backend.expectOne('/api/me');
      expect(req.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
      expect(req.request.headers.has('Authorization')).toBe(false);
      req.flush(null, { status: 401, statusText: 'Unauthorized' });
    });

    it('never sends the credentials to another host', async () => {
      await signInAsBob();

      http.get('https://example.com/api/x').subscribe();

      const req = backend.expectOne('https://example.com/api/x');
      expect(req.request.headers.has('Authorization')).toBe(false);
      req.flush({});
    });

    it('signs out and goes to /login when the stored credentials stop working', async () => {
      await signInAsBob();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

      const call = firstValueFrom(http.get('/api/access-requests'));
      backend
        .expectOne('/api/access-requests')
        .flush(null, { status: 401, statusText: 'Unauthorized' });

      await expect(call).rejects.toBeInstanceOf(HttpErrorResponse);
      expect(auth.signedIn()).toBe(false);
      expect(navigate).toHaveBeenCalledWith('/login');
    });

    it('leaves the session alone on a 403: wrong role is not a bad login', async () => {
      await signInAsBob();

      const call = firstValueFrom(http.get('/api/audit-log'));
      backend.expectOne('/api/audit-log').flush(null, { status: 403, statusText: 'Forbidden' });

      await expect(call).rejects.toBeInstanceOf(HttpErrorResponse);
      expect(auth.signedIn()).toBe(true);
    });
  });

  describe('guard', () => {
    const runGuard = () => TestBed.runInInjectionContext(() => authGuard({} as never, {} as never));

    it('redirects a signed-out user to /login', () => {
      const result = runGuard();
      expect(result).toBeInstanceOf(UrlTree);
      expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/login');
    });

    it('lets a signed-in user through', async () => {
      await signInAsBob();
      expect(runGuard()).toBe(true);
    });
  });
});
