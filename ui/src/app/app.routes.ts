import { Routes } from '@angular/router';
import { authGuard } from './auth/auth.guard';
import { Home } from './home/home';
import { Login } from './login/login';

export const routes: Routes = [
  { path: 'login', component: Login, title: 'Sign in · Access Central' },
  { path: '', component: Home, canActivate: [authGuard], title: 'Access Central' },
  { path: '**', redirectTo: '' },
];
