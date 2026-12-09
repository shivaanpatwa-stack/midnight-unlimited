import assert from 'node:assert/strict';

export async function benchmark(page, log, screenshot) {
  if (await page.locator('.cinematic-intro[open]').count()) await page.locator('[data-act=skip-intro]').click();
  const scenarios = [
    { name: 'healthy-city-rain', quality: 'medium', mode: 'custom', biome: 'city', weather: 'heavy-rain' },
    { name: 'critical-city-rain', quality: 'medium', mode: 'custom', biome: 'city', weather: 'heavy-rain', damage: 'hold' },
    { name: 'recovery-city-rain', quality: 'medium', mode: 'custom', biome: 'city', weather: 'heavy-rain', damage: 'recover' },
    { name: 'AI-circuit', quality: 'medium', mode: 'circuit', biome: 'motorsport', weather: 'clear' },
    { name: 'low-city-rain', quality: 'low', mode: 'custom', biome: 'city', weather: 'heavy-rain' },
    { name: 'high-city-rain', quality: 'high', mode: 'custom', biome: 'city', weather: 'heavy-rain' },
    { name: 'photo', quality: 'medium', mode: 'custom', biome: 'city', weather: 'heavy-rain' },
  ];
  for (const scenario of scenarios) {
    await page.evaluate((scenario) => {
      const game = midnight;
      game.setQuality(scenario.quality);
      game.updateSettings({ adaptiveResolution: true, trafficDensity: 'medium', resolutionScale: 1, hudMode: 'full' });
      game.startSession({
        mode: scenario.mode, biome: scenario.biome, weather: scenario.weather, timeOfDay: 'midnight',
        seed: 781, trafficDensity: scenario.damage ? 0 : undefined,
        damage: scenario.damage === 'hold' ? { recovery: 'off' } : undefined,
      });
      game.autopilot = true;
      game.autoNitro = scenario.mode === 'circuit';
    }, scenario);
    await page.waitForTimeout(4500);
    if (scenario.damage || scenario.name === 'photo') {
      await page.evaluate((scenario) => {
        const game = midnight;
        if (scenario.damage) {
          while (game.getDamage().integrity > 15) {
            game.integrity.damage(4);
            for (let i = 0; i < 20; i++) game.integrity.step(1 / 120, 25, 0);
          }
          if (scenario.damage === 'recover') {
            for (let i = 0; i < 1250; i++) game.integrity.step(1 / 120, 25, 0);
          }
        } else {
          game.pause();
          game.openPhoto();
          game.updatePhoto({ aspect: 'wide', warmth: 0.31, focus: 0.34, vignette: 0.38 });
        }
      }, scenario);
    }
    const sample = await page.evaluate(async (scenario) => {
      const g = midnight;
      const canvas = g.renderer.renderer;
      const gl = canvas.getContext();
      const rendererInfo = gl.getExtension('WEBGL_debug_renderer_info');
      const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const frames = [], cpu = [], gpu = [], pending = [];
      const render = g.renderer.render;
      const summary = (values) => {
        if (values.length === 0) return null;
        const sorted = [...values].sort((a, b) => a - b);
        return { median: sorted[Math.floor(sorted.length * 0.5)], p95: sorted[Math.floor(sorted.length * 0.95)], samples: sorted.length };
      };
      const status = () => ({ ...g.getDebugInfo(), integrity: g.getDamage().integrity, state: g.state,
        heapMb: performance.memory?.usedJSHeapSize / 1024 ** 2 });
      const before = status();
      if (scenario.name === 'photo') {
        // Photo normally redraws on demand. Measure its rendering cost during an active edit.
        g.photo.focus = 0.34;
      }
      g.renderer.render = function (...args) {
        const query = timer && gl.createQuery();
        if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
        const start = performance.now();
        render.apply(this, args);
        cpu.push(performance.now() - start);
        if (query) {
          gl.endQuery(timer.TIME_ELAPSED_EXT);
          pending.push(query);
        }
        while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
          const ready = pending.shift();
          if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(ready, gl.QUERY_RESULT) / 1e6);
          gl.deleteQuery(ready);
        }
      };
      await new Promise((done) => {
        let start, previous;
        function frame(now) {
          start ??= now;
          if (previous !== undefined) frames.push(now - previous);
          previous = now;
          if (scenario.name === 'photo') g.needsRender = true;
          if (now - start < 12000) requestAnimationFrame(frame);
          else done();
        }
        requestAnimationFrame(frame);
      });
      g.renderer.render = render;
      for (const query of pending) gl.deleteQuery(query);
      return {
        name: scenario.name, quality: scenario.quality, renderer: rendererInfo && gl.getParameter(rendererInfo.UNMASKED_RENDERER_WEBGL),
        fps: frames.length * 1000 / frames.reduce((sum, next) => sum + next, 0), frameMs: summary(frames),
        cpuSubmissionMs: summary(cpu), gpuMs: summary(gpu), before, after: status(),
      };
    }, scenario);
    assert.equal(sample.after.state, scenario.name === 'photo' ? 'photo' : 'playing', scenario.name);
    if (scenario.damage === 'recover') assert(sample.after.integrity > sample.before.integrity, 'Integrity must recover during performance sample');
    log(sample);
    await screenshot(scenario.name);
  }

  const churn = await page.evaluate(() => {
    const g = midnight;
    const cars = g.getVehicles();
    const studios = ['dark', 'white', 'neon', 'sunset', 'paddock'];
    const passes = [];
    for (let pass = 0; pass < 3; pass++) {
      for (let index = 0; index < 24; index++) {
        g.toMenu();
        g.setShowroomLighting(studios[index % studios.length]);
        g.previewVehicle(cars[index].id);
        g.garage.render(g.renderer, 0.016, false, true);
        g.startSession({ mode: 'endless', biome: 'highway', seed: 781 });
        g.restart();
        g.renderFrame(0, 0.016, 1);
      }
      passes.push({ ...g.getDebugInfo(), cache: g.visuals.size, stageSets: g.garage.lighting.groups.size });
    }
    return passes;
  });
  assert(churn.every(pass => pass.cache <= 5 && pass.stageSets <= 5));
  const [warm, middle, last] = churn;
  assert.equal(middle.geometries, last.geometries);
  assert.equal(middle.textures, last.textures);
  log({ churn: '72 menu/vehicle/studio/restart cycles', warm, middle, last });

  await page.evaluate(() => {
    midnight.startSession({ mode: 'endless', biome: 'city', weather: 'heavy-rain', seed: 781 });
    midnight.autopilot = true;
  });
  const soak = [];
  const started = Date.now();
  for (let minute = 1; minute <= 5; minute++) {
    await page.waitForTimeout(Math.max(0, started + minute * 60000 - Date.now()));
    const sample = await page.evaluate(() => ({
      ...midnight.getDebugInfo(), fps: midnight.getTelemetry().fps, elapsed: midnight.getRun().elapsed,
      distance: midnight.getTelemetry().distance, state: midnight.state, integrity: midnight.getDamage().integrity,
      roadSamples: midnight.road.samples.length, heapMb: performance.memory?.usedJSHeapSize / 1024 ** 2,
    }));
    assert.equal(sample.state, 'playing');
    assert(sample.roadSamples <= 2000, JSON.stringify(sample));
    soak.push(sample);
    log({ soakMinute: minute, ...sample });
  }
  assert(soak.at(-1).elapsed > 260, 'Five minutes of uninterrupted real-time game loop');
  await screenshot('endless-five-minutes');
}
