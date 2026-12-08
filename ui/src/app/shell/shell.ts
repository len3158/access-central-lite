import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { Role } from '../auth/role';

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

  protected readonly nav = computed<NavItem[]>(() => {
    const items: NavItem[] = [{ path: '/requests', label: this.auth.seesEveryone() ? 'All requests' : 'My requests' }];
    if (this.auth.hasRole(Role.Approver)) {
      items.push({ path: '/approvals', label: 'Approval queue' });
    }
    if (this.auth.hasRole(Role.Approver) || this.auth.hasRole(Role.Auditor)) {
      items.push({ path: '/revocations', label: 'Revocations' });
    }
    // Auditors only: those who act (approvers) don't review the record of their own actions.
    if (this.auth.hasRole(Role.Auditor)) {
      items.push({ path: '/audit', label: 'Audit log' });
    }
    return items;
  });

  protected readonly roles = computed(() => this.auth.user()?.roles.join(' · ') ?? '');

  protected signOut(): void {
    this.auth.logout();
    this.router.navigateByUrl('/login');
  }
}
