import { Component, computed, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';

/** Access requests: your own, or everyone's for approvers and auditors. */
@Component({
  selector: 'app-requests-page',
  templateUrl: './requests-page.html',
  styleUrl: './requests-page.css',
})
export class RequestsPage {
  private readonly auth = inject(AuthService);

  protected readonly seesEveryone = computed(
    () => this.auth.hasRole('APPROVER') || this.auth.hasRole('AUDITOR'),
  );
}
