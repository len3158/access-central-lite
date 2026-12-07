import { HttpClient, HttpErrorResponse, HttpStatusCode, httpResource } from '@angular/common/http';
import { Component, computed, inject, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, endpoints } from '../app-config';
import { AuthService } from '../auth/auth.service';
import { AccessRequest, IDEMPOTENCY_KEY_HEADER, NewRequest } from './requests.api';

/** What the page is told after a submit the server accepted. */
export interface Submitted {
  request: AccessRequest;
  /** false when the server recognised the key and returned the request it already had (200, not 201). */
  created: boolean;
}

/**
 * Files a new access request with an Idempotency-Key.
 *
 * One key per draft:
 * - Submitting the same draft again (double click, retry after a timeout) reuses the key,
 *   so the server returns the request it already saved instead of creating a second one.
 * - Editing any field makes a new key: it is now a different request, and reusing the old key
 *   for a different body is refused by the server (422).
 * - After a successful submit the form is cleared and a fresh key is made for the next request.
 */
@Component({
  selector: 'app-request-form',
  templateUrl: './request-form.html',
  styleUrl: './request-form.css',
})
export class RequestForm {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly config = inject(APP_CONFIG);
  private readonly api = endpoints(this.config);

  readonly submitted = output<Submitted>();

  protected readonly systems = httpResource<string[]>(() => this.api.systems);

  protected readonly targetSystem = signal('');
  protected readonly roleRequested = signal('');
  protected readonly justification = signal('');
  protected readonly key = signal(crypto.randomUUID());

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** True after a failure where the request may or may not have been saved. */
  protected readonly retrySafe = signal(false);

  protected readonly limits = this.config.limits;
  protected readonly complete = computed(
    () => !!this.targetSystem() && !!this.roleRequested().trim() && !!this.justification().trim(),
  );

  protected edit(field: 'targetSystem' | 'roleRequested' | 'justification', value: string): void {
    this[field].set(value);
    this.key.set(crypto.randomUUID());
    this.error.set(null);
    this.retrySafe.set(false);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.complete()) {
      return;
    }
    const body: NewRequest = {
      requesterId: this.auth.user()!.username,
      targetSystem: this.targetSystem(),
      roleRequested: this.roleRequested().trim(),
      justification: this.justification().trim(),
    };
    this.busy.set(true);
    this.error.set(null);
    try {
      const response = await firstValueFrom(
        this.http.post<AccessRequest>(this.api.accessRequests, body, {
          headers: { [IDEMPOTENCY_KEY_HEADER]: this.key() },
          observe: 'response',
        }),
      );
      this.submitted.emit({ request: response.body!, created: response.status === HttpStatusCode.Created });
      this.reset();
    } catch (err) {
      this.handleFailure(err);
    } finally {
      this.busy.set(false);
    }
  }

  private handleFailure(err: unknown): void {
    const status = err instanceof HttpErrorResponse ? err.status : 0;
    // No answer, or a server error: the request may have been saved before the reply was lost.
    // Keep the key, so sending it again returns that request instead of creating another duplicate.
    if (status === 0 || status >= HttpStatusCode.InternalServerError) {
      this.retrySafe.set(true);
      this.error.set("We couldn't confirm your request was saved.");
      return;
    }
    // 400, 403, 422...: the server read the request and refused it. The json tell us why.
    const detail = err instanceof HttpErrorResponse ? err.error?.detail : undefined;
    this.error.set(detail ?? `The request was refused (${status}).`);
  }

  private reset(): void {
    this.targetSystem.set('');
    this.roleRequested.set('');
    this.justification.set('');
    this.key.set(crypto.randomUUID());
    this.retrySafe.set(false);
  }
}
