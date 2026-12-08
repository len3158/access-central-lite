import { HttpClient, HttpErrorResponse, HttpStatusCode, httpResource } from '@angular/common/http';
import { Component, computed, inject, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, endpoints } from '../app-config';

/**
 * DEMO ONLY: flips the simulated target system between working and failing, so the
 * retry-then-escalate path can be shown live. The server decides whether it exists:
 * with access.demo.fail-toggle-enabled=false the endpoint is a 404 and this renders nothing.
 * Approvers only; the page doesn't mount it for anyone else, and the server answers 403 regardless.
 */
@Component({
  selector: 'app-demo-switch',
  template: `
    @if (position.hasValue()) {
      <div class="tile">
        <div>
          <div class="kicker">Demo only</div>
          <div class="label" id="demo-switch-label">Make downstream fail</div>
        </div>
        <button
          type="button"
          role="switch"
          class="switch"
          [class.on]="failing()"
          [attr.aria-checked]="failing()"
          aria-labelledby="demo-switch-label"
          [disabled]="busy()"
          (click)="toggle()"
        >
          <span class="knob"></span>
        </button>
      </div>
      @if (error(); as message) {
        <p class="error" role="alert">{{ message }}</p>
      }
    }
  `,
  styles: `
    .tile {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      height: 100%;
      box-sizing: border-box;
      padding: 14px 20px;
      background: var(--surface);
      border: 1px dashed #94a3b8;
      border-radius: 12px;
    }
    .kicker {
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--ink-muted);
    }
    .label {
      margin-top: 2px;
      font-size: 14px;
      font-weight: 600;
    }
    .switch {
      flex: none;
      position: relative;
      width: 52px;
      height: 30px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: #cbd5e1;
      cursor: pointer;
    }
    .switch.on {
      background: #c2410c;
    }
    .switch:disabled {
      cursor: progress;
    }
    .knob {
      position: absolute;
      top: 3px;
      left: 3px;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: #ffffff;
      transition: left 0.15s;
    }
    .switch.on .knob {
      left: 25px;
    }
    .error {
      margin: 8px 0 0;
      font-size: 13px;
      color: #7f1d1d;
    }
  `,
})
export class DemoSwitch {
  private readonly http = inject(HttpClient);
  private readonly url = endpoints(inject(APP_CONFIG)).downstreamSwitch;

  /** Tells the page the simulation changed, so it can refresh what it shows. */
  readonly changed = output<boolean>();

  /** The server's answer. A 404 (demo disabled) leaves it without a value, so nothing renders. */
  protected readonly position = httpResource<{ fail: boolean }>(() => this.url);
  protected readonly failing = computed(() =>
    this.position.hasValue() ? this.position.value().fail : false,
  );

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async toggle(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const now = await firstValueFrom(
        this.http.post<{ fail: boolean }>(this.url, { fail: !this.failing() }),
      );
      this.position.set(now);
      this.changed.emit(now.fail);
    } catch (err) {
      this.error.set(
        err instanceof HttpErrorResponse && err.status === HttpStatusCode.Forbidden
          ? 'Only approvers can use the demo switch.'
          : "Couldn't change the demo switch. Try again.",
      );
    } finally {
      this.busy.set(false);
    }
  }
}
