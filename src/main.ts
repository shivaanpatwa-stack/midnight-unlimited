/** Boot physics before mounting the game and its interface. */
import './style.css';
import { initPhysics } from './physics/PhysicsWorld';
import { Game } from './game/Game';
import { Hud } from './ui/Hud';
import { Menus } from './ui/Menus';
import { CinematicIntro } from './ui/CinematicIntro';
import { introPreference } from './persistence/Storage';

async function boot(): Promise<void> {
  const app = document.getElementById('app')!;
  const loading = document.querySelector<HTMLElement>('.loading')!;
  const status = loading.querySelector<HTMLElement>('[data-boot-status]')!;
  try {
    await initPhysics();
    status.textContent = 'Preparing showroom';
    const game = new Game(app);
    new Hud(game, app);
    const intro = new CinematicIntro(game, app, introPreference);
    new Menus(game, app, intro);
    game.toMenu();
    game.start();
    requestAnimationFrame(() => {
      loading.classList.add('done');
      app.classList.add('game-ready');
      loading.inert = true;
      intro.play();
      window.setTimeout(() => loading.remove(), 470);
    });
  } catch (e) {
    console.error(e);
    loading.classList.add('error');
    status.textContent = 'Could not start the game. Reload or try a browser with WebGL and WebAssembly enabled.';
  }
}

void boot();
