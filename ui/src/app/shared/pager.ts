import { Component, computed, input, output } from '@angular/core';

/** Previous / Next under a paged list. Hidden when everything fits on one page. Pages are 0-based. */
@Component({
  selector: 'app-pager',
  template: `
    @if (lastPage() > 0) {
      <nav class="pager" aria-label="Pages">
        <button type="button" class="secondary" [disabled]="page() === 0" (click)="pageChange.emit(page() - 1)">
          Previous
        </button>
        <span class="muted">Page {{ page() + 1 }} of {{ lastPage() + 1 }}</span>
        <button
          type="button"
          class="secondary"
          [disabled]="page() === lastPage()"
          (click)="pageChange.emit(page() + 1)"
        >
          Next
        </button>
      </nav>
    }
  `,
  styles: `
    .pager {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: 12px;
      padding: 12px 20px;
      border-top: 1px solid var(--line);
    }
  `,
})
export class Pager {
  readonly page = input.required<number>();
  readonly total = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly pageChange = output<number>();

  protected readonly lastPage = computed(() => Math.max(0, Math.ceil(this.total() / this.pageSize()) - 1));
}
