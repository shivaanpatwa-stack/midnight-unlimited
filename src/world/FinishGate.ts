import * as THREE from 'three';
import { ROAD_HALF, type Road, type RoadPoint } from './Road';

export class FinishGate {
  readonly group = new THREE.Group();
  private readonly paint: THREE.Mesh;
  private readonly point: RoadPoint = { x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1, rx: -1, rz: 0, slope: 0 };

  constructor() {
    const steel = new THREE.MeshStandardMaterial({ color: 0x444b55, roughness: 0.58, metalness: 0.5 });
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.3, 1.36, 0.56) });
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      this.group.add(mesh);
    };
    const edge = 11;
    for (const side of [-1, 1]) {
      box(0.33, 6.2, 0.48, side * edge, 3.1, 0, steel);
      box(0.08, 2.6, 0.07, side * edge, 3.1, -0.26, lamp);
    }
    box(edge * 2 + 0.33, 0.24, 0.48, 0, 6.18, 0, steel);
    box(edge * 2, 0.045, 0.045, 0, 6.07, -0.255, lamp);

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#0c0e13';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#f1ba76';
    ctx.fillRect(0, 0, 512, 8);
    ctx.fillRect(0, 120, 512, 8);
    ctx.font = 'bold 69px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('FINISH', 256, 89);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 1.7), new THREE.MeshBasicMaterial({ map: texture }));
    sign.rotation.y = Math.PI;
    sign.position.set(0, 5.22, -0.25);
    this.group.add(sign);
    const paint = document.createElement('canvas');
    paint.width = 64;
    paint.height = 8;
    const paintCtx = paint.getContext('2d')!;
    for (let col = 0; col < 16; col++) {
      for (let row = 0; row < 2; row++) {
        paintCtx.fillStyle = (col + row) % 2 ? '#e7e9eb' : '#21232b';
        paintCtx.fillRect(col * 4, row * 4, 4, 4);
      }
    }
    const paintMap = new THREE.CanvasTexture(paint);
    paintMap.colorSpace = THREE.SRGBColorSpace;
    this.paint = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2, 1.5).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: paintMap, roughness: 0.83 }));
    this.paint.position.y = 0.025;
    this.group.add(this.paint);
    this.group.visible = false;
  }

  update(road: Road, playerS: number, finishS: number | null, origin: THREE.Vector3): void {
    this.group.visible = finishS !== null && Math.abs(finishS - playerS) < 260;
    if (!this.group.visible || finishS === null) return;
    const p = road.pointAt(finishS, this.point);
    this.group.position.set(p.x - origin.x, p.y - origin.y, p.z - origin.z);
    this.group.rotation.y = p.heading;
    this.paint.scale.x = road.widthScaleAt(finishS);
    this.paint.rotation.x = -Math.atan(p.slope);
  }
}
