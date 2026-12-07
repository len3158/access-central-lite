import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';

/** The seeded demo users (V1 migration). Picking one only fills in the username. */
const DEMO_USERS = [
  { name: 'alice', roles: 'Requester' },
  { name: 'bob', roles: 'Requester · Approver' },
  { name: 'carol', roles: 'Auditor (read-only)' },
];

@Component({
  selector: 'app-login',
  templateUrl: './login.html',
  styleUrl: './login.css',
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly demoUsers = DEMO_USERS;
  protected readonly username = signal('alice');
  protected readonly password = signal('demo-password');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected pick(name: string): void {
    this.username.set(name);
    this.error.set(null);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.login(this.username().trim(), this.password());
      await this.router.navigateByUrl('/');
    } catch (err) {
      this.error.set(
        err instanceof HttpErrorResponse && err.status === 401
          ? 'Wrong username or password.'
          : "Can't reach the server. Is the Spring app running on port 8080?",
      );
    } finally {
      this.busy.set(false);
    }
  }
}
