// Original gameplay handoff checks recovered from the gameplay session's scratch test.
import type { RunMode } from '../src/game/Run';
import type { DamageOptions } from '../src/game/damage/DamageTypes';
import { VehicleIntegrity } from '../src/game/damage/VehicleIntegrity';
import { resolveDamageConfig } from '../src/game/damage/DamageConfig';
import { aiHit, aiPace, aiStep } from '../src/game/damage/AiIntegrity';
import { EventBus } from '../src/core/EventBus';
const DT = 1 / 120;
let fails = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) fails++; console.log((cond ? 'PASS ' : 'FAIL ') + msg); };
function make(diff: 'casual'|'arcade'|'expert' = 'arcade', mode: RunMode = 'endless', opts: DamageOptions = {}) {
  const bus = new EventBus();
  const ev: Record<string, number> = {};
  for (const k of ['damage:impact','damage:change','damage:severity','damage:recovery-start','damage:recovery-interrupt'] as const) bus.on(k, () => { ev[k] = (ev[k] ?? 0) + 1; });
  const v = new VehicleIntegrity(bus);
  v.configure(resolveDamageConfig(diff, mode, opts));
  v.reset();
  return { v, ev };
}
const run = (v: VehicleIntegrity, secs: number, speed = 30) => { for (let t = 0; t < secs; t += DT) v.step(DT, speed, speed * DT); };

// 1. one contact held for 30 physics steps counts once
{ const { v, ev } = make(); let total = 0;
  for (let i = 0; i < 30; i++) { total += v.hit('traffic', 12, 3, 1); v.step(DT, 30, 0.25); }
  ok(ev['damage:impact'] === 1, `held contact (30 steps @12 m/s) -> ${ev['damage:impact']} impact event, ${total.toFixed(2)} dmg`); }
// 1b. many hits within ONE step (same key) = exactly one hit
{ const { v } = make(); let t = 0; for (let i = 0; i < 50; i++) t += v.hit('wall', 15, 64, -1); const { v: one } = make(); const single = one.hit('wall', 15, 64, -1);
  ok(Math.abs(t - single) < 1e-9 && v.state.collisions === 1, `50 duplicate hits in one frame -> ${t.toFixed(2)} dmg = one hit ${single.toFixed(2)}`); }
{ const { v } = make(); for (let i = 0; i < 3; i++) { v.hit('traffic', 22, i); run(v, 1.2); } const b = v.integrity; v.hit('traffic', 40, 9);
  ok(b > 22 && v.integrity >= 1 && !v.disabled, `last chance: ${b.toFixed(1)} % + 40 m/s hit -> ${v.integrity.toFixed(1)} % (not disabled)`); }
// 2. escalation adds only the excess
{ const { v } = make(); const a = v.hit('traffic', 12, 5); v.step(DT, 30, .25); const b = v.hit('traffic', 20, 5);
  const { v: v2 } = make(); const c = v2.hit('traffic', 20, 5);
  ok(Math.abs(a + b - c) < 0.5 || a + b <= c * 1.2, `escalation 12->20: ${a.toFixed(2)} + ${b.toFixed(2)} vs single 20: ${c.toFixed(2)}`); }
// 3. scrapes never damage
{ const { v } = make(); let t = 0; for (let i = 0; i < 1200; i++) { t += v.hit('wall', 3.4, 64, -1); v.step(DT, 30, .25); }
  ok(t === 0, `10 s of scraping at 3.4 m/s -> ${t} dmg`); }
// 4. categories and curve
{ const { v } = make(); const rows: string[] = [];
  for (const imp of [4, 5, 7, 9, 11, 14, 17, 22, 28, 40]) { const { v: w } = make(); rows.push(`${imp}m/s ${w.category(imp)} ${w.hit('traffic', imp, 1).toFixed(1)}`); }
  console.log('   arcade curve: ' + rows.join(' | ')); void v; }
// 5. repeated contact every 0.7 s at 8 m/s drains gradually
{ const { v } = make(); const marks: number[] = [];
  for (let i = 0; i < 20; i++) { v.hit('traffic', 8, 7); run(v, 0.7); if (i % 5 === 4) marks.push(Math.round(v.integrity)); }
  ok(marks[0] > 80 && marks[3] < marks[0], `repeated 8 m/s contact every 0.7 s -> integrity after 5/10/15/20 hits: ${marks.join(', ')}`); }
// 6. max per hit, last chance, disable
{ const { v } = make(); const d = v.hit('wall', 40, 64); ok(d <= 28.01, `max single hit (arcade) ${d.toFixed(1)}`);
  const { v: w } = make(); for (let i = 0; i < 3; i++) { w.hit('traffic', 40, i); run(w, 1.2); }
  const before = w.integrity; w.hit('traffic', 40, 9);
  ok(before > 22 ? w.integrity >= 1 : true, `last chance: ${before.toFixed(1)} -> ${w.integrity.toFixed(1)} (not disabled from above 22)`);
  let n = 0; while (!w.disabled && n < 20) { run(w, 1.2); w.hit('traffic', 40, n % 30); n++; }
  ok(w.disabled && w.integrity === 0, `disabled after ${n} more major hits; integrity=${w.integrity}`);
  const after = w.hit('traffic', 40, 40); w.step(DT, 30, .25); ok(after === 0 && w.integrity === 0 && !w.state.recovering, 'disabled car takes no more hits and does not recover'); }
// 7. stacked contacts in one frame are budgeted
{ const { v } = make(); let t = 0; for (let k = 0; k < 8; k++) t += v.hit('traffic', 25, k); ok(t <= 38.01, `8 cars hit in one frame @25 m/s -> ${t.toFixed(1)} (budget 38)`); }
// 8. recovery
for (const diff of ['casual', 'arcade', 'expert'] as const) {
  const { v, ev } = make(diff); v.hit('traffic', 22, 1); run(v, 1.2); v.hit('traffic', 22, 2); run(v, 1.2); v.hit('traffic', 16, 3);
  const start = v.integrity; let t = 0, startAt = -1;
  while (v.integrity < 100 && t < 200) { v.step(DT, 30, .25); t += DT; if (startAt < 0 && v.state.recovering) startAt = t; }
  console.log(`   ${diff}: 3 hits -> ${start.toFixed(1)} %; recovery starts after ${startAt.toFixed(1)} s, full after ${t.toFixed(1)} s (events start=${ev['damage:recovery-start']})`);
}
{ const { v } = make(); v.hit('traffic', 30, 1); const s0 = v.integrity; run(v, 30, 0); ok(v.integrity === s0, `parked 30 s: no recovery (${s0.toFixed(1)} -> ${v.integrity.toFixed(1)})`); }
{ const { v, ev } = make(); v.hit('traffic', 30, 1); run(v, 12); const mid = v.integrity; v.hit('wall', 9, 64); ok(ev['damage:recovery-interrupt'] === 1 && !v.state.recovering, `collision interrupts recovery (${mid.toFixed(1)} -> ${v.integrity.toFixed(1)})`); }
{ const { v } = make(); v.hit('traffic', 30, 1); run(v, 8); v.interruptRecovery(); run(v, 5); ok(!v.state.recovering, 'reset restarts the recovery delay'); }
// critical slower than minor (both measured 3 s into recovery)
{ const { v } = make(); v.hit('traffic', 14, 1); run(v, 12.2); const r1 = v.state.recoveryRate;
  const { v: w } = make(); for (let i = 0; i < 3; i++) { w.hit('traffic', 40, i); run(w, 1.2); } run(w, 11); const r2 = w.state.recoveryRate;
  ok(r2 < r1, `recovery rate minor (${v.integrity.toFixed(0)} %) ${r1.toFixed(2)}/s vs critical (${w.integrity.toFixed(0)} %) ${r2.toFixed(2)}/s`); }
// 9. difficulty comparison
{ const seq = [9, 14, 20, 12, 26, 8, 16]; const out: string[] = [];
  for (const diff of ['casual', 'arcade', 'expert'] as const) { const { v } = make(diff); seq.forEach((imp, i) => { v.hit('traffic', imp, i); run(v, 1.5); }); out.push(`${diff} ${v.integrity.toFixed(1)}`); }
  console.log('   same 7-hit sequence over 10.5 s -> ' + out.join(' | ')); }
// 10. custom off / zen / grace / obstacles / survival
{ const { v } = make('arcade', 'custom', { intensity: 'off' }); v.hit('traffic', 40, 1); ok(v.integrity === 100 && !v.state.enabled, 'Custom Run damage off'); }
{ const { v } = make('arcade', 'custom', { intensity: 'heavy', recovery: 'off' }); v.hit('traffic', 14, 1); run(v, 40); ok(v.integrity < 100, `Custom heavy + no recovery: ${v.integrity.toFixed(1)} after 40 s`); }
{ const { v } = make('arcade', 'zen'); const d = v.hit('wall', 14, 64); console.log(`   zen wall hit @14 m/s: ${d.toFixed(2)}`); }
{ const { v } = make(); v.setGrace(1.5); const d = v.hit('traffic', 30, 1); ok(d === 0, 'grace period ignores spawn overlap'); }
{ const { v } = make('arcade', 'survival'); const a = v.obstacle('barricade', 40); run(v, .2); const b = v.obstacle('barrel', 40); run(v, .2); const c = v.obstacle('cone', 40);
  console.log(`   survival (normal) barricade ${a.toFixed(1)} barrel ${b.toFixed(1)} cone ${c.toFixed(1)}`);
  const r = v.repair(30); ok(r > 0, `repair pickup +${r.toFixed(1)}`); }
{ const { v } = make(); const a = v.obstacle('barricade', 40); const b = v.obstacle('barricade', 40); ok(b === 0, `two barricade blocks same step: ${a.toFixed(1)} + ${b}`); }
// 11. AI
{ const a = { integrity: 100, damageCooldown: 0, damageClean: 0 }; for (let i = 0; i < 10; i++) { aiHit(a, 30); for (let t = 0; t < 0.6; t += DT) aiStep(a, DT); }
  ok(a.integrity >= 30, `AI floor: ${a.integrity.toFixed(1)}, pace ${aiPace(a).toFixed(3)}`);
  for (let t = 0; t < 40; t += DT) aiStep(a, DT); ok(a.integrity === 100, 'AI recovers'); }
// 12. long endless: random light contacts at realistic rate, check sustainability
{ const { v } = make(); let rngS = 7; const rnd = () => ((rngS = (rngS * 16807) % 2147483647) / 2147483647);
  let min = 100; for (let t = 0; t < 1800; t += DT) { if (rnd() < DT / 25) v.hit('traffic', 6 + rnd() * 12, Math.floor(rnd() * 20)); v.step(DT, 45, 45 * DT); min = Math.min(min, v.integrity); }
  ok(!v.disabled, `30 min endless, a 6-18 m/s hit every ~25 s: alive, min ${min.toFixed(1)} %, end ${v.integrity.toFixed(1)} %`); }
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
if (fails) process.exitCode = 1;
