import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, endpoints } from '../app-config';
import { Role } from './role';

/** The answer of GET /api/me. */
export interface Me {
  username: string;
  roles: Role[];
}

/**
 * Who is signed in. The API is stateless HTTP Basic: there is no session or token,
 * the credentials go with every request. They are held here, in memory only,
 * so a page refresh signs the user out. Nothing is written to localStorage or cookies.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly api = endpoints(inject(APP_CONFIG));

  private readonly authHeader = signal<string | null>(null);
  private readonly me = signal<Me | null>(null);

  readonly user = this.me.asReadonly();
  readonly signedIn = computed(() => this.me() !== null);

  /** The Authorization header value for the interceptor, or null when signed out. */
  authorization(): string | null {
    return this.authHeader();
  }

  hasRole(role: Role): boolean {
    return this.me()?.roles.includes(role) ?? false;
  }

  /** Approvers and auditors get everyone's requests from the API; anyone else only their own. */
  readonly seesEveryone = computed(() => this.hasRole(Role.Approver) || this.hasRole(Role.Auditor));

  /**
   * Checks the credentials with GET /api/me and keeps them only if the server accepts them.
   * Rejects with the HttpErrorResponse on a 401 (or any other failure), leaving the user signed out.
   */
  async login(username: string, password: string): Promise<Me> {
    const header = basic(username, password);
    // The header is set here, not by the interceptor: nothing is stored until the server says yes.
    const me = await firstValueFrom(
      this.http.get<Me>(this.api.me, { headers: new HttpHeaders({ Authorization: header }) }),
    );
    this.authHeader.set(header);
    this.me.set(me);
    return me;
  }

  logout(): void {
    this.authHeader.set(null);
    this.me.set(null);
  }
}

/** "Basic base64(user:password)", encoded as UTF-8 so non-ASCII passwords survive (plain btoa would throw). */
function basic(username: string, password: string): string {
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  return 'Basic ' + btoa(String.fromCharCode(...bytes));
}
