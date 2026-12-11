import type { MinimapPoint, MinimapSnapshot } from '../game/EngineAPI';

const SIZE = 160;
const PLAYER_X = SIZE / 2;
const PLAYER_Y = 124;
const ROAD_INSET = 13;
const RIVAL_INSET = 7;
const RIVAL_COLOR = '#ff6b86';
const OUTLINE = '#11151e';

export class MinimapHud {
  readonly root = document.createElement('figure');
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly rivalKey: HTMLElement;

  constructor() {
    this.root.className = 'hud-map';
    this.root.innerHTML = `
      <canvas width="${SIZE * 2}" height="${SIZE * 2}" role="img" aria-label="Minimap showing the road ahead. The white arrow is your car. Pink markers show AI rivals."></canvas>
      <figcaption class="micro"><span><i aria-hidden="true"></i>You</span><span data-map-rivals hidden><i aria-hidden="true"></i>Rivals</span></figcaption>`;
    this.ctx = this.root.querySelector('canvas')!.getContext('2d');
    this.rivalKey = this.root.querySelector('[data-map-rivals]')!;
    this.ctx?.scale(2, 2);
    this.root.hidden = !this.ctx;
  }

  update(map: MinimapSnapshot): void {
    const ctx = this.ctx;
    if (!ctx) return;

    this.rivalKey.hidden = map.rivalCount === 0;
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Keep the whole preview on the map when the road doubles back.
    let scale = 0.36;
    for (const point of map.road) {
      const verticalRoom = point.ahead >= 0 ? PLAYER_Y - ROAD_INSET : SIZE - ROAD_INSET - PLAYER_Y;
      scale = Math.min(scale, (PLAYER_X - ROAD_INSET) / Math.abs(point.right), verticalRoom / Math.abs(point.ahead));
    }

    this.traceRoad(ctx, map.road, 0, scale);
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#303b4a';
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#7c8c9d';
    ctx.stroke();
    this.traceRoad(ctx, map.road, map.aheadIndex, scale);
    ctx.strokeStyle = '#d0e5f3';
    ctx.stroke();

    for (let i = 0; i < map.rivalCount; i++) this.drawRival(ctx, map.rivals[i], scale);
    ctx.save();
    ctx.translate(PLAYER_X, PLAYER_Y);
    ctx.rotate(map.playerHeading);
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.lineWidth = 2;
    ctx.strokeStyle = OUTLINE;
    ctx.fillStyle = '#f5f2f2';
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  private traceRoad(ctx: CanvasRenderingContext2D, road: MinimapSnapshot['road'], start: number, scale: number): void {
    ctx.beginPath();
    ctx.moveTo(PLAYER_X + road[start].right * scale, PLAYER_Y - road[start].ahead * scale);
    for (let i = start + 1; i < road.length; i++) {
      ctx.lineTo(PLAYER_X + road[i].right * scale, PLAYER_Y - road[i].ahead * scale);
    }
  }

  private drawRival(ctx: CanvasRenderingContext2D, rival: Readonly<MinimapPoint>, scale: number): void {
    const bearing = Math.atan2(rival.right, rival.ahead);
    const dx = Math.sin(bearing);
    const dy = -Math.cos(bearing);
    const verticalRoom = dy < 0 ? PLAYER_Y - RIVAL_INSET : SIZE - RIVAL_INSET - PLAYER_Y;
    const edge = Math.min((PLAYER_X - RIVAL_INSET) / Math.abs(dx), verticalRoom / Math.abs(dy));
    const distance = Math.hypot(rival.right, rival.ahead) * scale;
    // Separate nearby markers from the player arrow and pin distant ones to the edge.
    const radius = Math.max(14, Math.min(distance, edge));
    const x = PLAYER_X + dx * radius;
    const y = PLAYER_Y + dy * radius;
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x + 4, y);
    ctx.lineTo(x, y + 4);
    ctx.lineTo(x - 4, y);
    ctx.closePath();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = distance > edge ? RIVAL_COLOR : OUTLINE;
    ctx.fillStyle = distance > edge ? OUTLINE : RIVAL_COLOR;
    ctx.fill();
    ctx.stroke();
  }
}
