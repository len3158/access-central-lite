import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';

/** Landing page after sign-in: shows who is signed in until the real screens replace it. */
@Component({
  selector: 'app-home',
  template: `
    <main class="page">
      <h1>Signed in as {{ auth.user()?.username }}</h1>
      <p>Roles: {{ auth.user()?.roles?.join(', ') }}</p>
      <button type="button" (click)="signOut()">Sign out</button>
    </main>
  `,
  styles: `
    .page { max-width: 1200px; margin: 0 auto; padding: 32px 24px; }
    h1 { margin: 0 0 8px; font-size: 28px; }
    p { color: var(--ink-muted); }
    button { height: 40px; padding: 0 16px; border: 1px solid var(--line-strong);
             border-radius: var(--radius); background: var(--surface); font: inherit; cursor: pointer; }
  `,
})
export class Home {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected signOut(): void {
    this.auth.logout();
    this.router.navigateByUrl('/login');
  }
}
