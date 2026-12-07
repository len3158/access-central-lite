import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { APP_CONFIG } from '../app-config';
import { AuthService } from '../auth/auth.service';

@Component({
  selector: 'app-login',
  templateUrl: './login.html',
  styleUrl: './login.css',
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Demo shortcuts from the config: picking one only fills in the username. */
  protected readonly demo = inject(APP_CONFIG).demo;
  protected readonly username = signal(this.demo?.accounts[0]?.name ?? '');
  protected readonly password = signal(this.demo?.password ?? '');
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
        err instanceof HttpErrorResponse && err.status === HttpStatusCode.Unauthorized
          ? 'Wrong username or password.'
          : "Can't reach the server. Is the Spring app running?",
      );
    } finally {
      this.busy.set(false);
    }
  }
}
