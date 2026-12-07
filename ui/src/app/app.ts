import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/** The shell: every screen renders inside the router outlet. */
@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {}
