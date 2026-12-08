import { Routes } from '@angular/router';
import { ApprovalsPage } from './approvals/approvals-page';
import { AuditPage } from './audit/audit-page';
import { authGuard } from './auth/auth.guard';
import { Role } from './auth/role';
import { roleGuard } from './auth/role.guard';
import { Login } from './login/login';
import { RequestsPage } from './requests/requests-page';
import { RevocationsPage } from './revocations/revocations-page';
import { Shell } from './shell/shell';

export const routes: Routes = [
  { path: 'login', component: Login, title: 'Sign in · Access Central' },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'requests' },
      { path: 'requests', component: RequestsPage, title: 'Requests · Access Central' },
      {
        path: 'approvals',
        component: ApprovalsPage,
        canActivate: [roleGuard(Role.Approver)],
        title: 'Approval queue · Access Central',
      },
      {
        path: 'revocations',
        component: RevocationsPage,
        canActivate: [roleGuard(Role.Approver, Role.Auditor)],
        title: 'Pending revocations · Access Central',
      },
      {
        path: 'audit',
        component: AuditPage,
        canActivate: [roleGuard(Role.Auditor)],
        title: 'Audit log · Access Central',
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
