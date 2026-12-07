import { UPGRADE_NAMES, upgradePrice } from '../game/Career';
import type { MidnightEngine } from '../game/EngineAPI';
import { BODY_KITS, BUMPERS, DECALS, FINISHES, LIVERIES, SPOILERS, WHEEL_DESIGNS, computeStats, defaultCustomization, mergeCustomization, type CustomizationConfig, type PerformanceUpgrades } from '../vehicles/Customization';
import type { VehicleDef } from '../vehicles/VehicleDefs';
import { button, color, cr, icon, num, paints, range, select, specifications, toggle, wheelNames, wheelVisual } from './Presentation';

export const GARAGE_TABS = ['Paint', 'Wheels', 'Body', 'Graphics', 'Lights', 'Tuning'] as const;
export type GarageTab = typeof GARAGE_TABS[number];
const upgradeParts = Object.keys(UPGRADE_NAMES) as (keyof PerformanceUpgrades)[];
const lookKeys = [
  'primaryColor', 'secondaryColor', 'finish', 'wheelDesign', 'wheelColor', 'spoiler', 'bodyKit',
  'bumper', 'livery', 'decal', 'underglow', 'headlightColor', 'windowTint',
] as const satisfies readonly (keyof CustomizationConfig)[];

function appearanceMatches(a: CustomizationConfig, b: CustomizationConfig): boolean {
  return lookKeys.every((key) => a[key] === b[key]);
}

interface Draft {
  value: CustomizationConfig;
  history: CustomizationConfig[];
}

export class GarageStudio {
  private readonly engine: MidnightEngine;
  private readonly drafts = new Map<string, Draft>();
  private continuousEdit: keyof CustomizationConfig | null = null;
  tab: GarageTab = 'Paint';

  constructor(engine: MidnightEngine) {
    this.engine = engine;
  }

  private get car(): VehicleDef {
    return this.engine.getVehicles().find(({ id }) => id === this.engine.getVehicleId())!;
  }

  private get stored(): CustomizationConfig { return this.engine.getCustomization(); }
  private get draft(): Draft | undefined { return this.drafts.get(this.engine.getVehicleId()); }
  private get current(): CustomizationConfig { return this.draft?.value ?? this.stored; }
  get pending(): boolean { return !appearanceMatches(this.current, this.stored); }
  get canUndo(): boolean { return !!this.draft?.history.length; }
  get canReset(): boolean { return !appearanceMatches(this.current, defaultCustomization(this.car)); }

  preview(): void {
    if (this.pending) this.engine.previewCustomization(this.current);
    else this.engine.clearCustomizationPreview();
  }

  stopContinuousEdit(): void { this.continuousEdit = null; }

  edit(patch: Partial<CustomizationConfig>, continuous: keyof CustomizationConfig | null = null): void {
    const next = mergeCustomization(this.current, patch);
    if (appearanceMatches(this.current, next)) return;
    const id = this.engine.getVehicleId();
    const draft = this.draft ?? { value: this.stored, history: [] };
    if (!continuous || this.continuousEdit !== continuous) {
      if (draft.history.length === 24) draft.history.shift();
      draft.history.push(draft.value);
    }
    this.continuousEdit = continuous;
    draft.value = next;
    this.drafts.set(id, draft);
    this.preview();
  }

  undo(): void {
    this.stopContinuousEdit();
    const draft = this.draft;
    const previous = draft?.history.pop();
    if (draft && previous) {
      draft.value = previous;
      this.preview();
    }
  }

  resetAppearance(): void { this.edit(defaultCustomization(this.car)); }

  equip(): void {
    if (!this.pending) return;
    this.engine.applyCustomization(this.current);
    this.engine.clearCustomizationPreview();
    this.drafts.delete(this.engine.getVehicleId());
    this.stopContinuousEdit();
  }

  clearDrafts(): void {
    this.drafts.clear();
    this.stopContinuousEdit();
  }

  private get displayStats() {
    return computeStats(this.car, { ...this.current, performance: this.stored.performance });
  }

  stats(): string {
    const current = this.displayStats;
    const stock = this.car.stats;
    const speedChange = Math.round(current.topSpeed * 3.6) - Math.round(stock.topSpeed * 3.6);
    const handlingChange = Math.round(100 * (current.grip / stock.grip - 1));
    const weightChange = Math.round(current.mass - stock.mass);
    const signed = (n: number, improved: boolean) => n === 0 ? '' : `<small class="${improved ? 'stat-gain' : 'stat-loss'}">${n > 0 ? '+' : '−'}${Math.abs(n)}</small>`;
    const [speed, weight] = specifications(current);
    return `<div class="garage-spec"><div><span class="micro">${speed[0]}</span><b>${speed[1]}</b>${signed(speedChange, speedChange > 0)}</div><div><span class="micro">Grip vs stock</span><b>${handlingChange > 0 ? '+' : ''}${handlingChange}%</b></div><div><span class="micro">${weight[0]}</span><b>${weight[1]}</b>${signed(weightChange, weightChange < 0)}</div></div>`;
  }

  private upgradeEffect(part: keyof PerformanceUpgrades): string {
    const current = this.stored;
    const before = computeStats(this.car, current);
    const after = computeStats(this.car, { ...current, performance: { ...current.performance, [part]: current.performance[part] + 1 } });
    switch (part) {
      case 'engine': return `+${num((after.topSpeed - before.topSpeed) * 3.6)} km/h top speed · +${((after.accel - before.accel) / before.accel * 100).toFixed(1)}% acceleration`;
      case 'tires': return `+${((after.grip - before.grip) / before.grip * 100).toFixed(1)}% grip · +${((after.brake - before.brake) / before.brake * 100).toFixed(1)}% braking`;
      case 'nitro': return `+${(after.nitroCapacity - before.nitroCapacity).toFixed(2)} s capacity · +${((after.nitroAccel - before.nitroAccel) / before.nitroAccel * 100).toFixed(1)}% boost`;
      case 'weight': return `−${num(before.mass - after.mass)} kg · +${((after.accel - before.accel) / before.accel * 100).toFixed(1)}% acceleration`;
    }
  }

  upgrade(part: keyof PerformanceUpgrades): { title: string; detail: string; price: number } {
    const tier = this.stored.performance[part];
    return { title: `${UPGRADE_NAMES[part]} · Stage ${tier + 1}`, detail: this.upgradeEffect(part), price: upgradePrice(tier) };
  }

  private controls(c: CustomizationConfig): string {
    switch (this.tab) {
      case 'Paint': return `<div class="swatches" aria-label="Paint presets">${paints.map(([name, hex]) => `<button title="${name}" aria-label="${name}" aria-pressed="${c.primaryColor === hex}" data-paint="${hex}" style="--swatch:${hex}"></button>`).join('')}</div>
        ${color('Paint color', 'primaryColor', c.primaryColor)}${color('Accent color', 'secondaryColor', c.secondaryColor)}
        ${select('Finish', 'finish', c.finish, FINISHES)}`;
      case 'Wheels': return `<div class="rim-selector" aria-label="Wheel designs">${WHEEL_DESIGNS.map((value) => `<button data-wheel="${value}" title="${wheelNames[value]}" aria-pressed="${c.wheelDesign === value}">${wheelVisual(value)}<span>${wheelNames[value]}</span></button>`).join('')}</div>
        ${color('Wheel color', 'wheelColor', c.wheelColor)}`;
      case 'Body': return select('Body kit', 'bodyKit', c.bodyKit, BODY_KITS) + select('Front bumper', 'bumper', c.bumper, BUMPERS) +
        select('Spoiler', 'spoiler', c.spoiler, SPOILERS.map((v) => v === 'gtwing' ? [v, 'GT wing'] : v)) + range('Window tint', 'windowTint', c.windowTint, 0, 1, 0.02, 'part', '%', 100);
      case 'Graphics': return select('Livery', 'livery', c.livery, LIVERIES) + select('Door decal', 'decal', c.decal, DECALS.map((v) => v === 'number' ? [v, 'Race number 07'] : v)) + color('Livery color', 'secondaryColor', c.secondaryColor);
      case 'Lights': return color('Headlights', 'headlightColor', c.headlightColor) + color('Underglow color', 'underglow', c.underglow ?? '#39c4f8') + toggle('Underglow', 'glowToggle', !!c.underglow, 'part');
      case 'Tuning': return `<div class="upgrade-list">${upgradeParts.map((part) => {
        const tier = this.stored.performance[part];
        const price = upgradePrice(tier);
        const affordable = this.engine.getSave().career.credits >= price;
        return `<div class="upgrade-row"><div><strong>${UPGRADE_NAMES[part]}</strong><span class="micro tune-stage">${tier} / 3</span><p>${price ? this.upgradeEffect(part) : 'Fully upgraded'}</p></div>${button(price ? cr(price) : 'Maxed', `upgrade:${part}`, false, !price || !affordable)}</div>`;
      }).join('')}</div>`;
    }
  }

  render(): string {
    const garage = this.engine.getVehicles().filter(({ id }) => this.engine.getSave().career.owned.includes(id));
    return `<section class="stage-panel garage-panel">
      <p class="eyebrow">Customization studio</p><h1>Garage</h1>
      ${select('Owned cars', 'car', this.car.id, garage.map((car) => [car.id, car.name]), 'garage')}
      <div class="subnav" aria-label="Customization categories">${GARAGE_TABS.map((tab) => `<button data-garage-tab="${tab}" aria-pressed="${tab === this.tab}">${tab}</button>`).join('')}</div>
      <div class="part-options" data-section="${this.tab}">${this.controls(this.current)}</div>
      <div data-garage-stats>${this.stats()}</div>
      <div class="garage-actions">
        ${button('Undo', 'undo-part', false, !this.canUndo)}${button('Reset', 'reset-parts', false, !this.canReset)}
        ${button(`Equip look ${icon('check')}`, 'equip-parts', true, !this.pending)}
      </div>
      <p class="garage-status micro" data-draft-status aria-live="polite">${this.pending ? 'Live preview · equip to save' : 'Equipped appearance'}</p>
    </section>`;
  }
}
