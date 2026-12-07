/**
 * Entry point: boots physics (WASM), creates the engine and the temporary
 * Phase 1 UI, then drops into the attract-mode menu.
 */
import './style.css';
import { initPhysics } from './physics/PhysicsWorld';
import { Game } from './game/Game';
import { Hud } from './ui/Hud';
import { Menus } from './ui/Menus';

async function boot(): Promise<void> {
  const app = document.getElementById('app')!;
  const loading = document.createElement('div');
  loading.className = 'loading';
  loading.textContent = 'MIDNIGHT // UNLIMITED';
  document.body.appendChild(loading);
  try {
    await initPhysics();
    const game = new Game(app);
    new Hud(game, app);
    new Menus(game, app);
    game.toMenu();
    game.start();
    requestAnimationFrame(() => loading.classList.add('done'));
    setTimeout(() => loading.remove(), 1000);
  } catch (e) {
    console.error(e);
    loading.classList.add('error');
    loading.textContent = 'Could not start the game. This browser may not support WebGL or WebAssembly. ' + String(e);
  }
}

void boot();
