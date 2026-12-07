import { Routes } from '@angular/router';
import { authGuard } from './auth/auth.guard';
import { Login } from './login/login';
import { RequestsPage } from './requests/requests-page';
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
    ],
  },
  { path: '**', redirectTo: '' },
];
