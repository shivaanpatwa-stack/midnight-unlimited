import assert from 'node:assert/strict';
import { benchmark } from './limit-break-performance.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

const suite = process.argv[2] ?? 'modes';
assert(['modes', 'visuals', 'saves', 'performance', 'layout', 'production'].includes(suite), 'Choose a verification suite');
const modulePath = process.env.MIDNIGHT_PLAYWRIGHT;
const { chromium } = await import(modulePath ? pathToFileURL(resolve(modulePath)).href : 'playwright');
const base = suite === 'production' ? 'http://127.0.0.1:5191/midnight-unlimited/' : 'http://127.0.0.1:5190/';
const directory = resolve(process.env.MIDNIGHT_QA_DIR ?? join(homedir(), 'Downloads', 'Midnight Limit Break QA', 'integration'), suite);
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await context.newPage();
page.setDefaultTimeout(8000);
const report = { suite, browser: browser.version(), errors: [], checks: [] };
page.on('pageerror', (error) => report.errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') report.errors.push(message.text()); });
page.on('response', (res) => { if (res.status() >= 400) report.errors.push(res.status() + ' ' + res.url()); });
const click = (selector) => page.locator(selector).first().click();
const shot = (name) => page.screenshot({ path: join(directory, name + '.png'), animations: 'disabled', timeout: 12000 });
const choose = (selector, value) => page.locator(selector).selectOption(value);
const slot = '?save=limit-break-integration-' + suite;
const ready = async (url = base + slot) => {
  await page.goto(url);
  await page.waitForSelector('.game-ready');
  await page.waitForSelector('.loading', { state: 'detached' });
};
const skip = async () => { if (await page.locator('.cinematic-intro[open]').count()) await click('[data-act=skip-intro]'); };
const log = (row) => { report.checks.push(row); console.log(JSON.stringify(row)); };
const evalGame = (fn, arg) => page.evaluate(fn, arg);
const settle = async (ms = 450) => page.waitForTimeout(ms);

async function setupControlledRuns() {
  await evalGame(() => {
    const game = window.midnight;
    game.renderer.renderer.setAnimationLoop(null);
    const save = JSON.parse(game.exportSave());
    Object.assign(save.career, { credits: 100000, xp: 100000, owned: game.getVehicles().map(v => v.id), promotionRewards: ['challenger', 'pro', 'elite', 'legend'] });
    game.importSave(JSON.stringify(save));
    game.updateSettings({ difficulty: 'casual', trafficDensity: 'off', aiDifficulty: 'easy', reducedMotion: true });
    window.qa = {
      tick(seconds) {
        for (let i = 0; i < Math.round(seconds * 120) && game.state === 'playing'; i++) game.fixedStep(1 / 120);
      },
      draw(dt = 0) {
        game.renderFrame(dt, dt || 0.016, 1);
        for (const listener of game.frameListeners) listener(0.05);
      },
      hit() {
        return game.integrity.hit('wall', 33, 64, -1);
      },
      disable() {
        // Use the live damage model with the real hit cap, repeat window and cooldown.
        // Advance only the damage clock here so a timed mode cannot finish during hit setup.
        for (let hit = 0; hit < 100 && !game.getDamage().disabled; hit++) {
          game.integrity.hit('wall', 40, 64, -1);
          for (let step = 0; step < 100; step++) game.integrity.step(1 / 120, 20, 0);
        }
        this.tick(0.02);
        this.draw();
      },
    };
  });
}

const modeList = [
  ['endless', 'free', 36], ['drift', 'skill', 65], ['time', 'skill', 70], ['stunt', 'skill', 79],
  ['zen', 'free', 20], ['sprint', 'competitive', 136], ['custom', 'free', 36], ['circuit', 'competitive', 460],
  ['elimination', 'competitive', 157], ['drag', 'competitive', 44], ['checkpoint', 'skill', 460],
  ['precision', 'skill', 145], ['gymkhana', 'skill', 124], ['survival', 'skill', 125],
  ['arcade', 'skill', 124], ['rival', 'career', 350], ['championship', 'career', 450],
];
const free = ['endless', 'zen', 'custom'];
const races = ['time', 'sprint', 'circuit', 'elimination', 'drag', 'rival', 'championship'];

async function startMode(mode, group) {
  await click('nav [data-tab=Modes]');
  await click(`[data-group=${group}]`);
  await click(`[data-mode=${mode}]`);
  if (mode === 'championship') await choose('[data-run=seriesDivision]', 'rookie');
  await click('[data-act=drive]');
}

async function testModes() {
  await skip();
  await setupControlledRuns();
  for (const [mode, group, seconds] of modeList) {
    await startMode(mode, group);
    const before = await evalGame((id) => {
      const g = window.midnight;
      g.autopilot = true;
      g.autoNitro = ['sprint', 'circuit', 'elimination', 'rival', 'championship'].includes(id);
      g.autoTargetD = 1.8;
      qa.tick(5);
      qa.draw();
      return { mode: g.getRun().mode, state: g.state, integrity: g.getDamage().integrity, elapsed: g.getRun().elapsed };
    }, mode);
    assert.equal(before.mode, mode);
    assert.equal(before.state, 'playing', mode);
    assert(before.elapsed > 1, mode);
    assert(await page.locator('.hud-speed').isVisible(), mode);
    assert(await page.locator('.hud-integrity').isVisible(), mode);
    assert.equal(await page.locator('.hud-integrity').count(), 1);
    if (!free.includes(mode)) assert(await page.locator('.hud-objective').isVisible(), mode);
    await shot(mode + '-hud');

    const recovery = await evalGame((id) => {
      const g = window.midnight;
      const dealt = qa.hit();
      const start = g.getDamage().integrity;
      qa.draw();
      const meter = document.querySelector('.integrity-heading strong').textContent;
      g.pause();
      qa.tick(3);
      const frozen = g.getDamage().integrity === start;
      g.resume();
      // A clean moving interval through the actual fixed-step path. Survival's
      // hazard layout is exercised in the separate normal-result run.
      for (let i = 0; i < 3600 && g.state === 'playing' && g.getDamage().recoveryRate === 0; i++) qa.tick(1 / 120);
      qa.draw();
      return { dealt, start, meter, frozen, recovered: g.getDamage().recoveryRate > 0, state: g.state, integrity: g.getDamage().integrity, id };
    }, mode);
    assert(recovery.dealt > 0 && recovery.start < 100 && recovery.frozen, JSON.stringify(recovery));
    assert.equal(recovery.meter, Math.ceil(recovery.start - 1e-6) + '%', mode);
    // A drag run ends sooner than its default recovery delay. Narrowly test that
    // its enabled model can recover with sufficient clean time.
    if (!recovery.recovered) {
      assert.equal(mode, 'drag', 'No recovery: ' + JSON.stringify(recovery));
      assert.equal(recovery.state, 'results');
    }
    if (recovery.state === 'results') await click('.result-actions [data-act=restart]');
    const dnf = await evalGame(() => {
      const g = window.midnight;
      qa.tick(5);
      const score = g.getTelemetry().score;
      let ended = 0, disabled = 0;
      const offEnd = g.events.on('session:finish', () => ended++);
      const offDisabled = g.events.on('vehicle:disabled', () => disabled++);
      qa.disable();
      const result = structuredClone(g.getResult());
      const save = g.exportSave();
      const balance = g.getSave().career.credits;
      qa.tick(5);
      g.finishRun();
      g.disableVehicle();
      const stable = save === g.exportSave() && balance === g.getSave().career.credits;
      offEnd();
      offDisabled();
      return { result, ended, disabled, score, stable, series: g.getSave().career.championship, history: g.getSave().career.history[0] };
    });
    assert(dnf.result?.disabled && dnf.result.completed && dnf.result.mode === mode, JSON.stringify(dnf));
    assert.equal(dnf.result.damage.final, 0, mode);
    assert(dnf.result.score >= dnf.score && dnf.stable, mode);
    assert.deepEqual([dnf.ended, dnf.disabled], [1, 1], mode);
    if (mode !== 'zen') assert(dnf.history?.disabled && dnf.history.mode === mode, mode);
    if (races.includes(mode)) assert.match(JSON.stringify(dnf.result), /DNF/, mode);
    if (mode === 'sprint') assert.equal(dnf.result.place, 4);
    if (mode === 'drag' || mode === 'rival') assert.equal(dnf.result.place, 2);
    if (mode === 'championship') {
      assert.equal(dnf.series.round, 1);
      assert.equal(dnf.series.points.You, 0);
      assert.match(dnf.series.history[0], /DNF/);
      assert(dnf.result.nextRound);
      assert.match(await page.locator('.result-actions [data-act=restart]').innerText(), /Next round/);
    }
    assert.equal(await page.locator('.result-panel').getAttribute('data-outcome'), 'disabled', mode);
    assert.equal(await page.locator('.result-panel .stat-grid').getByText('Integrity', { exact: true }).count(), 1, mode);
    await shot(mode + '-disabled');
    await click('.result-actions [data-act=restart]');
    assert.deepEqual(await evalGame(() => [midnight.state, midnight.getDamage().integrity]), ['playing', 100], mode);
    await evalGame(() => { qa.tick(5); qa.disable(); });
    assert.equal(await page.locator('.result-panel').getAttribute('data-outcome'), 'disabled', mode);
    await click('.result-actions [data-act=menu-home]');
    if (mode === 'championship') await evalGame(() => midnight.resetChampionship());

    await startMode(mode, group);
    const normal = await evalGame(({ mode, seconds }) => {
      const g = window.midnight;
      const start = g.getSave().career.credits;
      g.autopilot = true;
      g.autoNitro = ['sprint', 'circuit', 'elimination', 'rival', 'championship'].includes(mode);
      if (mode === 'survival') g.autoTargetD = 1.8;
      qa.tick(seconds);
      if (['endless', 'zen', 'custom'].includes(mode)) g.finishRun();
      qa.draw();
      return { result: g.getResult(), state: g.state, creditDelta: g.getSave().career.credits - start };
    }, { mode, seconds });
    assert(normal.result?.completed && !normal.result.disabled && normal.result.mode === mode, JSON.stringify(normal));
    assert.equal(normal.creditDelta, normal.result.credits, mode);
    if (mode === 'zen') assert.equal(normal.result.credits, 0, mode);
    assert.notEqual(await page.locator('.result-panel').getAttribute('data-outcome'), 'disabled', mode);
    await shot(mode + '-finished');
    await click('.result-actions [data-act=menu-home]');
    assert.equal(await evalGame(() => midnight.state), 'menu', mode);
    log({ mode, recovery: recovery.recovered ? 'fixed step' : 'event ended before delay', disabled: dnf.result.title,
      final: normal.result.title ?? (normal.result.success ? 'Target met' : 'Time elapsed'),
      success: normal.result.success, credits: normal.result.credits, xp: normal.result.xp, remainingIntegrity: normal.result.damage.final });
  }
}

async function testVisuals() {
  await page.locator('.cinematic-intro[open]').waitFor();
  await shot('intro');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.cinematic-intro[open]').count(), 0);
  await shot('home');
  await click('nav [data-tab=Settings]');
  await page.locator('[data-intro=enabled]').uncheck();
  await ready();
  assert.equal(await page.locator('.cinematic-intro[open]').count(), 0);
  await click('nav [data-tab=Settings]');
  await click('[data-act=replay-intro]');
  await page.locator('.cinematic-intro[open]').waitFor();
  await page.locator('.cinematic-intro[open]').waitFor({ state: 'hidden' });
  log({ intro: 'Escape, replay, timed exit and reload with intro turned off' });

  await evalGame(() => {
    const fixture = JSON.parse(midnight.exportSave());
    fixture.career.owned = midnight.getVehicles().map(car => car.id);
    fixture.career.credits = 100000;
    midnight.importSave(JSON.stringify(fixture));
  });
  await click('nav [data-tab=Garage]');
  for (const studio of ['dark', 'white', 'neon', 'sunset', 'paddock']) {
    await choose('[data-studio-preset=lighting]', studio);
    await settle();
    assert.equal(await evalGame(() => midnight.getSave().preferences.studioLighting), studio);
    await shot('studio-' + studio);
  }
  for (const view of ['front', 'rear', 'side', 'paint', 'wheels', 'lights', 'body']) {
    await click('[data-act="inspect:' + view + '"]');
    await settle();
    assert.equal(await page.locator('[data-act="inspect:' + view + '"]').getAttribute('aria-pressed'), 'true');
    await shot('inspection-' + view);
  }
  await click('[data-act="inspect:paint"]');
  await page.locator('[data-act=hotspot]').waitFor();
  await click('[data-act=hotspot]');
  assert(await page.locator('#studio-inspection').isVisible());
  const controlledOrbit = await evalGame(() => midnight.garage.targetYaw);
  await page.locator('.showroom-input').focus();
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await evalGame(() => midnight.garage.targetYaw), controlledOrbit);
  const paint = page.locator('[data-paint]').last();
  const color = await paint.getAttribute('data-paint');
  await paint.click();
  await click('[data-act=equip-parts]');
  if (await page.locator('[data-act=confirm-buy]').isVisible()) await click('[data-act=confirm-buy]');
  assert.equal(await evalGame(() => midnight.getCustomization().primaryColor), color);
  await page.setViewportSize({ width: 375, height: 812 });
  await settle();
  assert.equal(await evalGame(() => document.documentElement.scrollWidth > innerWidth), false);
  await shot('garage-mobile');
  await page.setViewportSize({ width: 1280, height: 720 });
  log({ garage: 'five studios, seven views, interactive hotspot, keyboard orbit, paint-equipping, 375-pixel layout' });

  await click('nav [data-tab=Dealership]');
  const models = await evalGame(() => midnight.getVehicles().map(({ id, name }) => ({ id, name })));
  assert.equal(models.length, 24);
  const selector = '[data-dealer-model=model]';
  const filter = '[data-dealer=className]';
  const firstClass = await page.locator(filter + ' option').nth(1).getAttribute('value');
  await choose(filter, firstClass);
  assert(await page.locator(selector + ' option').count() < 24);
  await choose('[data-dealer=sort]', 'price');
  await choose(filter, '');
  await choose('[data-dealer=sort]', 'catalog');
  for (const { id, name } of models) {
    await choose(selector, id);
    await settle(210);
    assert.equal(await page.locator('.dealer-panel .vehicle-title').innerText(), name);
    await shot('dealer-' + id);
  }
  await click('[data-act=compare-car]');
  assert(await page.locator('[data-compare]').isVisible());

  await setupControlledRuns();
  for (const { id, name } of models) {
    const appearance = await evalGame((id) => {
      const g = midnight;
      g.startSession({ mode: 'custom', vehicleId: id, biome: 'city', seed: 781, weather: 'clear', trafficDensity: 0 });
      g.autopilot = true;
      qa.tick(4);
      qa.draw();
      const v = g.visual;
      const wheels = v.wheels.map(w => w.pivot.position.toArray());
      const healthy = v.cosmeticWear.value.toArray();
      const stages = [];
      for (const expected of ['light', 'moderate', 'heavy', 'critical']) {
        for (let i = 0; i < 45 && g.getDamage().severity !== expected; i++) {
          g.integrity.damage(5);
          for (let step = 0; step < 38; step++) g.integrity.step(1 / 120, 20, 0);
        }
        qa.draw(1 / 60);
        const damage = g.getDamage();
        stages.push({ stage: damage.severity, wear: v.cosmeticWear.value.toArray(), integrity: damage.integrity,
          lights: [...v.lampLevels], smoke: damage.smokeIntensity });
      }
      for (let i = 0; i < 38; i++) qa.draw(1 / 60);
      const steady = JSON.stringify(wheels) === JSON.stringify(v.wheels.map(w => w.pivot.position.toArray()));
      return { healthy, stages, steady, spawnedSmoke: g.effects.smoke.alive > 0, cache: g.visuals.size };
    }, id);
    assert(appearance.healthy.every(value => value === 0), id);
    assert.deepEqual(appearance.stages.map(stage => stage.stage), ['light', 'moderate', 'heavy', 'critical'], id);
    assert(appearance.stages[0].wear[1] > 0 && appearance.stages[0].wear[2] === 0, id);
    assert(appearance.stages[1].wear[2] > 0 && appearance.stages[1].smoke === 0, id);
    assert(appearance.stages[2].smoke > 0 && appearance.stages[3].smoke > appearance.stages[2].smoke, id);
    assert(appearance.stages[3].lights[0] !== appearance.stages[3].lights[1], id);
    assert(appearance.steady && appearance.spawnedSmoke && appearance.cache <= 5, id);
    await shot('critical-' + id);
    const restored = await evalGame(() => {
      const g = midnight;
      const original = g.visual.cosmeticWear.value.z;
      // Advance the actual clean-drive recovery curve at a steady speed.
      let intermediate;
      for (let i = 0; i < 120 * 130 && g.getDamage().integrity < 100; i++) {
        g.integrity.step(1 / 120, 30, 0);
        if (g.getDamage().integrity > 45 && intermediate === undefined) {
          qa.draw();
          intermediate = g.visual.cosmeticWear.value.z;
        }
      }
      qa.draw();
      return { integrity: g.getDamage().integrity, fading: intermediate > 0 && intermediate < original, clean: g.visual.cosmeticWear.value.length() === 0, lights: [...g.visual.lampLevels] };
    });
    assert(restored.integrity === 100 && restored.fading && restored.clean && restored.lights[0] === restored.lights[1], id);
    log({ vehicle: name, id, healthy: true, fullDamageRange: true, restored: true, unchangedWheels: true });
  }

  const routes = ['highway', 'mountain', 'city', 'industrial', 'expressway', 'coastal', 'forest', 'desert', 'snow', 'future', 'underground', 'motorsport'];
  const available = await evalGame(async () => Object.keys((await import('/src/world/Biomes.ts')).BIOMES));
  assert.equal(available.length, routes.length);
  const weather = ['clear', 'overcast', 'light-rain', 'heavy-rain', 'fog', 'snow'];
  const clocks = ['sunrise', 'daytime', 'sunset', 'twilight', 'midnight'];
  for (const [i, route] of available.entries()) {
    const climate = route === 'snow' ? 'snow' : weather[i % 5];
    const clock = clocks[i % clocks.length];
    const state = await evalGame(({ route, climate, clock }) => {
      midnight.startSession({ mode: 'custom', biome: route, weather: climate, timeOfDay: clock, trafficDensity: 0, seed: 781 });
      qa.tick(4);
      qa.draw();
      const { biome, weather, timeOfDay } = midnight.getTelemetry();
      return { biome, weather, timeOfDay };
    }, { route, climate, clock });
    assert.deepEqual(state, { biome: route, weather: climate, timeOfDay: clock });
    await shot('route-' + route);
    log({ route, climate, clock });
  }
  await evalGame(() => { midnight.toMenu(); midnight.autopilot = false; midnight.start(); });
  await click('[data-act=quick-drive]');
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => midnight.getTelemetry().speedKmh > 45);
  await page.keyboard.down('e');
  await page.waitForFunction(() => midnight.getTelemetry().nitroActive);
  await shot('keyboard-nitro');
  await page.keyboard.up('e');
  await page.keyboard.up('ArrowUp');
  await page.keyboard.press('Escape');
  await click('[data-act=photo]');
  for (const preset of ['clean', 'film', 'night', 'detail']) {
    await click('[data-act="photo-preset:' + preset + '"]');
    await settle(150);
    await shot('photo-' + preset);
  }
  await click('[data-act="photo-preset:film"]');
  await click('[data-act=hide-photo]');
  assert.equal(await page.locator('.photo-panel').isVisible(), false);
  assert(await page.locator('.photo-matte').isVisible());
  await click('.photo-restore');
  const downloadPromise = page.waitForEvent('download');
  await click('[data-act=capture]');
  const download = await downloadPromise;
  const destination = join(directory, 'photo-cinematic.png');
  await download.saveAs(destination);
  const { readFile } = await import('node:fs/promises');
  const png = await readFile(destination);
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  assert(Math.abs(width / height - 2.39) < 0.015);
  await shot('photo-controls');
  log({ driving: 'Arrow Up, real nitro input, Escape pause', photo: 'four presets, clean preview, cinematic PNG', width, height });
}

async function testSavesAndControls() {
  await skip();
  const key = 'midnight-unlimited:save:' + new URLSearchParams(slot.slice(1)).get('save');
  await evalGame((key) => {
    const fixture = JSON.parse(midnight.exportSave());
    const car = midnight.getVehicles()[5].id;
    fixture.version = 6;
    delete fixture.preferences;
    delete fixture.stats.bestCleanStreak;
    delete fixture.stats.vehiclesDisabled;
    fixture.selectedVehicle = car;
    fixture.career.credits = 28761;
    fixture.career.xp = 3268;
    fixture.career.owned.push(car);
    fixture.career.mastery[car] = { distance: 1234, finishes: 4 };
    fixture.career.records.endless = 6420;
    fixture.career.championship = { division: 'rookie', round: 1, points: { You: 12 }, history: ['Highway: P2'] };
    fixture.career.trophies.rookie = 2;
    fixture.career.challenges = ['first-shift'];
    fixture.career.cosmetics[car] = ['hood:vented', 'wheelDesign:forged8'];
    fixture.customization[car] = { ...midnight.getCustomization(car), primaryColor: '#224488', performance: { engine: 2, tires: 1 } };
    fixture.settings.quality = 'low';
    fixture.settings.musicVolume = 0.23;
    fixture.bindings = { ...midnight.input.bindings, nitro: ['KeyN'] };
    localStorage.setItem(key + ':intro-v1', 'off');
    localStorage.setItem(key, JSON.stringify(fixture));
    window.originalFixture = fixture;
  }, key);
  await ready();
  assert.equal(await page.locator('.cinematic-intro[open]').count(), 0);
  const migrations = await evalGame(async (key) => {
    const { Storage } = await import('/src/persistence/Storage.ts');
    const input = JSON.parse(localStorage.getItem(key));
    const migrated = [];
    for (let version = 1; version <= 8; version++) {
      const fixture = structuredClone(input);
      fixture.version = version;
      if (version > 6) Object.assign(fixture.stats, { bestCleanStreak: 1765, vehiclesDisabled: 3 });
      if (version === 8) fixture.preferences = { studioLighting: 'neon', intro: true, photo: { aspect: 'square', warmth: -0.6 }, customRun: { damage: 'heavy', recovery: 'fast' } };
      const storage = new Storage();
      storage.import(JSON.stringify(fixture));
      const { career, settings, preferences, stats, selectedVehicle, customization, bindings } = storage.data;
      migrated.push({ version, credits: career.credits, xp: career.xp, owned: career.owned.includes(input.selectedVehicle),
        record: career.records.endless, trophy: career.trophies.rookie, divisionPoints: career.championship.points.You,
        color: customization[selectedVehicle].primaryColor, engine: customization[selectedVehicle].performance.engine,
        level: settings.quality, music: settings.musicVolume, nitro: bindings.nitro[0], intro: preferences.intro,
        studio: preferences.studioLighting, photo: preferences.photo.aspect, recovery: preferences.customRun.recovery,
        streak: stats.bestCleanStreak, disabled: stats.vehiclesDisabled, schema: storage.data.version,
        challenges: career.challenges, cosmetics: career.cosmetics[selectedVehicle], mastery: career.mastery[selectedVehicle] });
    }
    // Recovery from a damaged primary save and safe refusal to overwrite a newer one.
    const valid = localStorage.getItem(key);
    localStorage.setItem(key + ':backup', valid);
    localStorage.setItem(key, '{invalid');
    const backedUp = new Storage().data.career.credits === input.career.credits;
    localStorage.setItem(key, '{"version":999}');
    const future = new Storage();
    let rejected = false;
    try { future.import(valid); } catch { rejected = true; }
    future.save();
    const untouched = localStorage.getItem(key) === '{"version":999}';
    localStorage.setItem(key, valid);
    return { migrated, backedUp, rejected, untouched };
  }, key);
  assert(migrations.backedUp && migrations.rejected && migrations.untouched);
  for (const row of migrations.migrated) {
    assert.deepEqual([row.credits, row.xp, row.owned, row.record, row.trophy, row.divisionPoints, row.color, row.engine, row.level, row.music, row.nitro, row.schema],
      [28761, 3268, true, 6420, 2, 12, '#224488', 2, 'low', 0.23, 'KeyN', 8]);
    assert.deepEqual([row.streak, row.disabled], row.version >= 7 ? [1765, 3] : [0, 0]);
    assert.equal(row.intro, row.version === 8);
    assert.deepEqual(row.challenges, ['first-shift']);
    assert(row.cosmetics.includes('hood:vented') && row.cosmetics.includes('wheelDesign:forged8'));
    assert.deepEqual(row.mastery, { distance: 1234, finishes: 4 });
  }
  assert.deepEqual(migrations.migrated.at(-1).studio, 'neon');
  assert.deepEqual(migrations.migrated.at(-1).photo, 'square');
  assert.deepEqual(migrations.migrated.at(-1).recovery, 'fast');
  log({ saves: 'v1–v8 fixtures, legacy intro, backup recovery and newer-version protection' });

  await evalGame(() => {
    localStorage.setItem('midnight-unlimited:save:backup', 'back-up-sentinel');
    localStorage.setItem('midnight-unlimited:save:intro-v1', 'off');
  });
  for (const query of ['?save=', '?save=bad%20slot', '?save=bad&save=other', '?save=backup', '?save=intro-v1']) {
    await ready(base + query);
    await skip();
    await evalGame(() => midnight.updatePreferences({ intro: false }));
    assert.deepEqual(await evalGame(() => ['midnight-unlimited:save', 'midnight-unlimited:save:backup', 'midnight-unlimited:save:intro-v1']
      .map(key => localStorage.getItem(key))), [null, 'back-up-sentinel', 'off'], query);
  }
  await ready();
  await skip();
  await setupControlledRuns();
  const hitValues = [];
  for (const intensity of ['off', 'light', 'standard', 'heavy']) {
    await click('nav [data-tab=Modes]');
    await click('[data-group=free]');
    await click('[data-mode=custom]');
    await choose('[data-run=damage]', intensity);
    assert.equal(await page.locator('[data-run=recovery]').count(), intensity === 'off' ? 0 : 1);
    await choose('[data-run=environment]', 'city');
    await choose('[data-run=traffic]', 'heavy');
    await choose('[data-run=weather]', 'heavy-rain');
    await choose('[data-run=timeOfDay]', 'twilight');
    await choose('[data-run=cycleTime]', 'cycle');
    await choose('[data-run=drivingDifficulty]', 'arcade');
    await click('[data-act=drive]');
    const observed = await evalGame(() => {
      const g = midnight;
      qa.tick(4);
      const dealt = qa.hit();
      qa.draw();
      const { biome, weather, timeOfDay } = g.getTelemetry();
      const hidden = document.querySelector('.hud-integrity').hidden;
      const run = g.sessionOpts;
      g.toMenu();
      return { dealt, hidden, biome, weather, timeOfDay, traffic: run.trafficDensity, cycle: run.cycleTime, difficulty: run.drivingDifficulty };
    });
    assert.deepEqual([observed.biome, observed.weather, observed.timeOfDay, observed.traffic, observed.cycle, observed.difficulty], ['city', 'heavy-rain', 'twilight', 1, true, 'arcade']);
    assert.equal(observed.hidden, intensity === 'off');
    hitValues.push(observed.dealt);
  }
  assert(hitValues[0] === 0 && hitValues[1] < hitValues[2] && hitValues[2] < hitValues[3]);

  const recovery = [];
  for (const pace of ['off', 'slow', 'standard', 'fast']) {
    await click('nav [data-tab=Modes]');
    await click('[data-group=free]');
    await click('[data-mode=custom]');
    await choose('[data-run=recovery]', pace);
    await click('[data-act=drive]');
    const state = await evalGame(() => {
      const g = midnight;
      qa.tick(4);
      qa.hit();
      let started = null;
      for (let i = 1; i <= 120 * 15; i++) {
        g.integrity.step(1 / 120, 30, 0);
        if (started === null && g.getDamage().recoveryRate > 0) started = i / 120;
      }
      const rate = g.getDamage().recoveryRate;
      g.toMenu();
      return { started, rate };
    });
    recovery.push(state);
  }
  assert.equal(recovery[0].started, null);
  assert(recovery[1].started > recovery[2].started && recovery[2].started > recovery[3].started);
  await ready();
  await skip();
  await click('nav [data-tab=Modes]');
  await click('[data-mode=custom]');
  assert.equal(await page.locator('[data-run=damage]').inputValue(), 'heavy');
  assert.equal(await page.locator('[data-run=recovery]').inputValue(), 'fast');
  assert.equal(await page.locator('[data-run=weather]').inputValue(), 'heavy-rain');
  log({ custom: { hitValues, recovery, reloaded: true, weather: 'heavy rain', clock: 'dynamic', traffic: 'heavy' } });

  await setupControlledRuns();
  const collision = await evalGame(() => {
    const g = midnight;
    g.updateSettings({ difficulty: 'arcade', cameraShake: 0, hudMode: 'minimal' });
    g.startSession({ mode: 'custom', biome: 'highway', seed: 781, weather: 'clear', trafficDensity: 0 });
    g.autopilot = false;
    qa.tick(2);
    const p = g.player;
    g.road.pointAt(p.roadS, g.pt);
    p.placeOnRoad(p.roadS, g.road.barrierAt(p.roadS) - p.halfWidth - 0.12, 21);
    p.vel.x += g.pt.rx * 24;
    p.vel.z += g.pt.rz * 24;
    let impacts = 0, rumble = 0, impulses = 0;
    const off = g.events.on('damage:impact', () => impacts++);
    const rumbleBefore = g.input.rumble;
    const impulseBefore = g.rig.addImpulse;
    g.input.rumble = () => rumble++;
    g.rig.addImpulse = (...args) => { impulses++; impulseBefore.apply(g.rig, args); };
    qa.tick(0.12);
    qa.draw();
    off();
    g.input.rumble = rumbleBefore;
    g.rig.addImpulse = impulseBefore;
    return { impacts, rumble, impulses, integrity: g.getDamage().integrity, shake: g.rig.shakeAmount };
  });
  assert(collision.integrity < 100, JSON.stringify(collision));
  assert.deepEqual([collision.impacts, collision.rumble, collision.impulses, collision.shake], [1, 1, 1, 0]);
  const critical = await evalGame(() => {
    const g = midnight;
    while (g.getDamage().integrity > 16) {
      g.integrity.damage(3);
      for (let i = 0; i < 25; i++) g.integrity.step(1 / 120, 25, 0);
    }
    qa.draw();
    const hud = document.querySelector('.hud-integrity');
    const pct = hud.querySelector('strong').textContent;
    const severity = hud.dataset.severity;
    const before = g.getDamage().integrity;
    g.resetVehicle();
    qa.draw();
    return { pct, severity, resetHealed: before !== g.getDamage().integrity };
  });
  assert.equal(critical.severity, 'critical');
  assert(!critical.resetHealed);
  assert(await page.locator('.hud-integrity').isVisible());
  await shot('minimal-critical');
  await evalGame(() => { midnight.updateSettings({ hudMode: 'off' }); qa.draw(); });
  assert.equal(await page.locator('.hud-integrity').isVisible(), false);
  log({ collision, critical, hudOff: true });
  const clean = await evalGame(() => {
    const g = midnight;
    g.toMenu();
    g.startSession({ mode: 'endless', biome: 'city', seed: 781, weather: 'clear', trafficDensity: 0 });
    g.autopilot = true;
    g.autoTargetD = 0;
    const drive = g.autoDrive;
    g.autoDrive = function (out) {
      drive.call(this, out);
      out.throttle = this.player.speed < 25 ? 0.72 : 0;
      out.brake = this.player.speed > 28 ? 0.3 : 0;
      return out;
    };
    let sections = 0, sectionBonus = 0;
    const off = g.events.on('streak:section', ({ bonus }) => { sections++; sectionBonus += bonus; });
    qa.tick(102);
    g.autoDrive = drive;
    g.finishRun();
    off();
    const damage = g.getResult().damage;
    return { sections, sectionBonus, flawless: damage.flawlessBonus, record: damage.cleanRecord, stats: g.getSave().stats.bestCleanStreak };
  });
  assert(clean.sections >= 2 && clean.sectionBonus >= 500 && clean.flawless > 0 && clean.stats >= 2000 && clean.record, JSON.stringify(clean));
  log({ cleanDriving: clean });
}

async function testResultLayout() {
  await skip();
  await setupControlledRuns();
  await startMode('championship', 'career');
  await evalGame(() => { midnight.autopilot = true; qa.tick(21); qa.disable(); });
  const result = page.locator('.result-panel');
  for (const [width, height] of [[1280, 720], [375, 812]]) {
    await page.setViewportSize({ width, height });
    const layout = await result.evaluate((panel) => {
      const title = panel.querySelector('h1').getBoundingClientRect();
      return { scrollTop: panel.scrollTop, heading: title.top >= 0 && title.bottom <= innerHeight,
        height: panel.clientHeight, contentHeight: panel.scrollHeight, overflow: panel.scrollWidth > panel.clientWidth };
    });
    assert(layout.heading && layout.scrollTop === 0 && !layout.overflow, JSON.stringify(layout));
    await shot('championship-disabled-' + width);
    log({ results: 'Championship DNF', viewport: [width, height], ...layout });
  }
  await click('.result-actions [data-act=restart]');
  assert.deepEqual(await evalGame(() => [midnight.state, midnight.getDamage().integrity]), ['playing', 100]);
}

try {
  await ready();
  if (suite === 'modes') await testModes();
  if (suite === 'visuals') await testVisuals();
  if (suite === 'saves') await testSavesAndControls();
  if (suite === 'performance') await benchmark(page, log, shot);
  if (suite === 'layout') await testResultLayout();
  if (suite === 'production') {
    await skip();
    await click('nav [data-tab=Modes]');
    await page.waitForFunction(() => document.querySelector('.mode-image')?.naturalWidth > 0);
    const paths = await evalGame(() => performance.getEntriesByType('resource').map(entry => new URL(entry.name).pathname));
    assert(paths.some(path => /^\/midnight-unlimited\/assets\/index.*\.js$/.test(path)));
    assert(paths.some(path => /^\/midnight-unlimited\/previews\//.test(path)));
    await click('[data-act=drive]');
    await page.locator('.hud-integrity').waitFor();
    await shot('prefixed-drive');
    log({ base, assets: paths.filter(path => path.startsWith('/midnight-unlimited/')).length, game: 'playing' });
  }
  assert.equal(await evalGame(() => localStorage.getItem('midnight-unlimited:save')), null);
  assert.deepEqual(report.errors, []);
} catch (error) {
  report.failure = error.stack;
  await shot('failure').catch(() => {});
  throw error;
} finally {
  await writeFile(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser.close();
}
