import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../auth/auth.service';

interface NavItem {
  path: string;
  label: string;
}

/**
 * The frame around every signed-in screen: brand, navigation, who is signed in, sign out.
 * Links are shown by role for convenience only; the server checks the role on every call.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './shell.html',
  styleUrl: './shell.css',
})
export class Shell {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Approvers and auditors get everyone's requests from the API; anyone else only their own. */
  protected readonly seesEveryone = computed(
    () => this.auth.hasRole('APPROVER') || this.auth.hasRole('AUDITOR'),
  );

  protected readonly nav = computed<NavItem[]>(() => [
    { path: '/requests', label: this.seesEveryone() ? 'All requests' : 'My requests' },
  ]);

  protected readonly roles = computed(() => this.auth.user()?.roles.join(' · ') ?? '');

  protected signOut(): void {
    this.auth.logout();
    this.router.navigateByUrl('/login');
  }
}
