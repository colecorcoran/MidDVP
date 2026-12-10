// Glowing ribbons: tail-light trails behind the player, motion streaks on passing lights.
import * as THREE from 'three';
import type { Road, RoadFrame } from '@middvp/shared';

const frame = {} as RoadFrame;

/** Additive quads rebuilt every frame, fading from head to tail. */
export class QuadBuffer {
  readonly object: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private n = 0;

  constructor(private readonly max: number) {
    this.pos = new Float32Array(max * 18);
    this.col = new Float32Array(max * 18);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.object = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    );
    this.object.frustumCulled = false;
  }

  begin() {
    this.n = 0;
  }

  /** a0/a1 is the bright end, b0/b1 the faded end. */
  quad(a0: THREE.Vector3, a1: THREE.Vector3, b0: THREE.Vector3, b1: THREE.Vector3, r: number, g: number, b: number, fadeA: number, fadeB: number) {
    if (this.n >= this.max) return;
    const o = this.n++ * 18;
    [a0, a1, b0, a1, b1, b0].forEach((v, i) => {
      v.toArray(this.pos, o + i * 3);
      const f = v === a0 || v === a1 ? fadeA : fadeB;
      this.col.set([r * f, g * f, b * f], o + i * 3);
    });
  }

  /** A streak lying along the road, drawn as two crossed strips. */
  add(road: Road, s: number, d: number, h: number, length: number, r: number, g: number, b: number) {
    const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const [dd, dh] of [[0.07, 0], [0, 0.07]]) {
      [[s, -1], [s, 1], [s + length, -1], [s + length, 1]].forEach(([u, side], i) => {
        const f = road.frame(u, frame);
        const lat = d + dd * side;
        p[i].set(f.x - f.tz * lat, f.y + h + dh * side, f.z + f.tx * lat);
      });
      this.quad(p[0], p[1], p[2], p[3], r, g, b, 0.45, 0);
    }
  }

  end() {
    this.object.geometry.setDrawRange(0, this.n * 6);
    this.object.geometry.attributes.position.needsUpdate = true;
    this.object.geometry.attributes.color.needsUpdate = true;
  }
}

const POINTS = 22;

/** The red ribbons off one car's tail lights (blue-white under nitro). */
export class Trails {
  private readonly buffer = new QuadBuffer(POINTS * 8);
  readonly streaks = new QuadBuffer(1400);
  readonly object = this.buffer.object;
  private history: { l: THREE.Vector3; r: THREE.Vector3; t: number }[] = [];

  update(car: THREE.Object3D, time: number, strength: number, boost: number, low: boolean) {
    car.updateMatrixWorld();
    const l = new THREE.Vector3(-0.62, 0.82, -2.28).applyMatrix4(car.matrixWorld);
    const r = new THREE.Vector3(0.62, 0.82, -2.28).applyMatrix4(car.matrixWorld);
    const last = this.history[0];
    // a jump (restart, respawn) must not stretch a ribbon across the map
    if (last && (last.l.distanceTo(l) > 15 || time < last.t)) this.history = [];
    if (!last || time > last.t) this.history.unshift({ l, r, t: time });
    this.history.length = Math.min(this.history.length, low ? 8 : POINTS);

    this.buffer.begin();
    if (strength > 0.02) {
      const up = new THREE.Vector3(0, 0.07, 0);
      const side = new THREE.Vector3();
      const n = this.history.length;
      for (let i = 0; i < n - 1; i++) {
        const a = this.history[i];
        const b = this.history[i + 1];
        const fa = (1 - i / n) ** 1.6 * strength;
        const fb = (1 - (i + 1) / n) ** 1.6 * strength;
        for (const key of ['l', 'r'] as const) {
          const p = a[key];
          const q = b[key];
          side.set(-(q.z - p.z), 0, q.x - p.x).setLength(0.08);
          for (const w of [up, side]) {
            this.buffer.quad(
              p.clone().add(w), p.clone().sub(w), q.clone().add(w), q.clone().sub(w),
              1.7 - boost * 1.25, 0.03 + boost * 0.45, 0.05 + boost * 1.5, fa * 0.7, fb * 0.7,
            );
          }
        }
      }
    }
    this.buffer.end();
  }
}
