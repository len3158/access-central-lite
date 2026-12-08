import { Component, input, output } from '@angular/core';

/** What happened after an action. The tone picks the colour; errors are announced as alerts. */
export interface Notice {
  tone: 'success' | 'pending' | 'error';
  text: string;
}

/** The dismissible banner shown above a list after an action. Styles are in src/styles.css (.notice). */
@Component({
  selector: 'app-notice-banner',
  template: `
    <div class="notice" [class]="notice().tone" [attr.role]="notice().tone === 'error' ? 'alert' : 'status'">
      <span>{{ notice().text }}</span>
      <button type="button" class="dismiss" aria-label="Dismiss" (click)="dismiss.emit()">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18"></path>
        </svg>
      </button>
    </div>
  `,
})
export class NoticeBanner {
  readonly notice = input.required<Notice>();
  readonly dismiss = output();
}
