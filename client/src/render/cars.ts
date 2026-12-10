// Procedural car models: one detailed player car, instanced traffic.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRAFFIC_KINDS } from '@middvp/shared';
import { radialTexture } from './sprites.ts';

// Models face +z, wheels on y = 0.

interface Shape {
  /** side profile of the painted body as [z, y] */
  body: [number, number][];
  cabin: [number, number][];
  roof?: [number, number, number]; // zFrom, zTo, y
  width: number;
  length: number;
  wheelR: number;
}

const SHAPES: Record<string, Shape> = {
  player: {
    body: [[-2.2, 0.32], [2.15, 0.3], [2.24, 0.52], [1.9, 0.7], [0.75, 0.86], [-1.5, 0.93], [-2.18, 0.9], [-2.24, 0.6]],
    cabin: [[-1.45, 0.9], [-0.7, 1.27], [0.15, 1.27], [0.95, 0.84]],
    roof: [-0.74, 0.2, 1.28],
    width: 1.9,
    length: 4.4,
    wheelR: 0.36,
  },
  sedan: {
    body: [[-2.3, 0.35], [2.25, 0.35], [2.3, 0.7], [1.3, 0.92], [-1.6, 0.98], [-2.3, 0.92]],
    cabin: [[-1.55, 0.95], [-0.95, 1.43], [0.45, 1.43], [1.25, 0.9]],
    roof: [-0.98, 0.48, 1.44],
    width: 1.8,
    length: 4.6,
    wheelR: 0.34,
  },
  suv: {
    body: [[-2.4, 0.42], [2.3, 0.42], [2.4, 0.9], [1.35, 1.12], [-2.35, 1.2]],
    cabin: [[-2.34, 1.18], [-2.18, 1.8], [0.45, 1.8], [1.25, 1.1]],
    roof: [-2.2, 0.48, 1.81],
    width: 1.9,
    length: 4.8,
    wheelR: 0.4,
  },
  van: {
    body: [[-2.7, 0.45], [2.55, 0.45], [2.7, 1.0], [1.9, 1.3], [1.25, 2.25], [-2.68, 2.3]],
    cabin: [[1.3, 2.18], [1.9, 1.34], [0.4, 1.34], [0.4, 2.18]],
    width: 1.95,
    length: 5.4,
    wheelR: 0.4,
  },
  bus: {
    body: [[-5.7, 0.55], [5.6, 0.55], [5.75, 1.4], [5.55, 3.2], [-5.7, 3.2]],
    cabin: [[-5.2, 2.65], [5.3, 2.65], [5.45, 1.75], [-5.2, 1.75]],
    width: 2.35,
    length: 11.5,
    wheelR: 0.5,
  },
  truck: {
    body: [[3.3, 0.7], [5.4, 0.7], [5.5, 1.7], [5.1, 2.9], [3.3, 2.95]],
    cabin: [[4.5, 2.75], [5.16, 2.75], [5.46, 1.75], [4.5, 1.75]],
    width: 2.1,
    length: 11,
    wheelR: 0.52,
  },
};

function extrude(points: [number, number][], width: number, bevel: number) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2); // shape x becomes +z
  return geo;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();

function parts(shape: Shape, truck = false) {
  const body: THREE.BufferGeometry[] = [extrude(shape.body, shape.width, 0.14)];
  const glass: THREE.BufferGeometry[] = [extrude(shape.cabin, shape.width + (shape.length === 11.5 ? 0.04 : -0.18), 0.1)];
  if (shape.roof) {
    const [a, b, y] = shape.roof;
    body.push(box(shape.width - 0.26, 0.07, b - a, 0, y, (a + b) / 2));
  }
  const wheels: THREE.BufferGeometry[] = [];
  const rims: THREE.BufferGeometry[] = [];
  const half = shape.length / 2;
  const axles = truck ? [4.4, -2.9, -4.3] : [half - 0.82, -half + 0.82];
  for (const z of axles) {
    for (const side of [-1, 1]) {
      const x = side * (shape.width / 2 - 0.13);
      wheels.push(
        new THREE.CylinderGeometry(shape.wheelR, shape.wheelR, 0.3, 16).rotateZ(Math.PI / 2).translate(x, shape.wheelR, z).toNonIndexed(),
      );
      for (let k = 0; k < 3; k++) {
        rims.push(
          new THREE.BoxGeometry(0.32, shape.wheelR * 1.25, 0.06).rotateX((k * Math.PI) / 3).translate(x, shape.wheelR, z).toNonIndexed(),
        );
      }
    }
  }
  if (truck) {
    // trailer
    body.push(box(2.15, 2.6, 8.2, 0, 2.35, -1.3));
    wheels.push(box(1.7, 0.4, 10, 0, 0.85, 0));
  }
  const rear = -half;
  const tailY = truck ? 1.15 : shape.body[0][1] + 0.42;
  const tail = [-1, 1].map((s) => box(0.46, 0.12, 0.06, s * (shape.width / 2 - 0.36), tailY, rear - 0.04));
  if (truck) for (const s of [-1, 1]) tail.push(box(0.1, 0.1, 0.06, s * 0.98, 3.55, rear - 0.02));
  const headY = truck ? 1.15 : 0.62;
  const head = [-1, 1].map((s) => box(0.4, 0.13, 0.08, s * (shape.width / 2 - 0.38), headY, half + (truck ? 0.0 : 0.02)));
  return {
    body: mergeGeometries(body),
    glass: mergeGeometries(glass),
    wheels: mergeGeometries(wheels),
    rims: mergeGeometries(rims),
    tail: mergeGeometries(tail),
    head: mergeGeometries(head),
    tailY,
    headY,
  };
}

function materials() {
  return {
    paint: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.65, roughness: 0.24, envMapIntensity: 1.4 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x05080d, metalness: 0.9, roughness: 0.08, envMapIntensity: 1.8 }),
    tyre: new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.75 }),
    rim: new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.9, roughness: 0.3 }),
  };
}

export class PlayerCar {
  readonly group = new THREE.Group();
  private readonly chassis = new THREE.Group();
  private readonly tailMat = new THREE.MeshBasicMaterial();
  private readonly flames: THREE.Mesh[] = [];
  private readonly headlights: THREE.Mesh;
  private readonly flameGlow: THREE.Sprite;
  private readonly paint: THREE.MeshStandardMaterial;
  private readonly underGlow: THREE.Mesh;

  constructor(color: number) {
    const shape = SHAPES.player;
    const g = parts(shape);
    const m = materials();
    m.paint.color.set(color);
    this.paint = m.paint;
    this.headlights = new THREE.Mesh(g.head, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.35, 2.6) }));
    this.chassis.add(
      this.headlights,
      new THREE.Mesh(g.body, m.paint),
      new THREE.Mesh(g.glass, m.glass),
      new THREE.Mesh(g.tail, this.tailMat),
    );
    this.group.add(this.chassis, new THREE.Mesh(g.wheels, m.tyre), new THREE.Mesh(g.rims, m.rim));

    // light bar, spoiler, diffuser
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.035, 0.04), this.tailMat);
    bar.position.set(0, g.tailY, -2.26);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 0.36), m.paint);
    wing.position.set(0, 1.12, -2.02);
    const dark = new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.5, metalness: 0.4 });
    for (const side of [-0.62, 0.62]) {
      const stay = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.14), dark);
      stay.position.set(side, 1.0, -2.02);
      this.chassis.add(stay);
    }
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.18, 0.2), dark);
    diffuser.position.set(0, 0.38, -2.2);
    this.chassis.add(bar, wing, diffuser);

    const flameGeo = new THREE.ConeGeometry(0.14, 1.5, 12, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.75);
    for (const side of [-0.5, 0.5]) {
      for (const [scale, color] of [
        [1, new THREE.Color(0.08, 0.45, 2.2)],
        [0.55, new THREE.Color(0.9, 1.4, 2.4)],
      ] as const) {
        const flame = new THREE.Mesh(
          flameGeo,
          new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        flame.position.set(side, 0.4, -2.28);
        flame.userData.scale = scale;
        flame.visible = false;
        this.flames.push(flame);
        this.chassis.add(flame);
      }
    }
    this.flameGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: radialTexture(), color: 0x1d5fb0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.flameGlow.position.set(0, 0.45, -2.7);
    this.chassis.add(this.flameGlow);

    this.underGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 5.8).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: radialTexture(), color: 0x1668ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.underGlow.position.y = 0.04;
    this.group.add(this.underGlow);
  }

  setColor(color: number) {
    this.paint.color.set(color);
  }

  /** The hood camera sits behind the lamps, so their glare would fill the screen. */
  showHeadlights(visible: boolean) {
    this.headlights.visible = visible;
  }

  update(time: number, braking: boolean, boosting: boolean, steer: number, speed: number, ghost: boolean) {
    this.tailMat.color.setRGB(braking ? 9 : 3, 0.06, 0.1);
    this.chassis.rotation.z = steer * Math.min(1, speed / 30) * 0.045;
    this.chassis.position.y = Math.sin(time * 37) * 0.004 * Math.min(1, speed / 40);
    for (const flame of this.flames) {
      flame.visible = boosting;
      const flicker = 0.8 + 0.35 * Math.sin(time * 61 + flame.position.x * 9) + Math.random() * 0.2;
      flame.scale.set(flame.userData.scale, flame.userData.scale, flame.userData.scale * flicker * 1.2);
    }
    this.flameGlow.visible = boosting;
    this.flameGlow.scale.setScalar(1.3 + Math.random() * 0.25);
    (this.underGlow.material as THREE.MeshBasicMaterial).opacity = boosting ? 0.8 : 0.28;
    this.group.visible = !ghost || Math.floor(time * 14) % 2 === 0;
  }
}

const COLORS = [0x8f959e, 0x1b1f27, 0xd8dce2, 0x7a1016, 0x0f2a52, 0x3b4048, 0x0e3b33, 0x6b5330];
const MAX_PER_KIND = 70;

/** Instanced meshes for every traffic car, filled in fresh each frame. */
export class TrafficFleet {
  readonly group = new THREE.Group();
  private readonly kinds: { meshes: THREE.InstancedMesh[]; paint: THREE.InstancedMesh; n: number; tailY: number; headY: number }[] = [];
  private readonly glow: THREE.Points;
  private readonly glowPos = new Float32Array(MAX_PER_KIND * 4 * 4 * 3);
  private readonly glowCol = new Float32Array(MAX_PER_KIND * 4 * 4 * 3);
  private glowCount = 0;
  private readonly amberPos = new Float32Array(600 * 3);
  private readonly amber: THREE.Points;
  private amberCount = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly v = new THREE.Vector3();

  constructor() {
    const m = materials();
    const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.08, 0.1) });
    const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.7, 3) });
    for (const name of ['sedan', 'suv', 'van', 'truck', 'bus']) {
      const g = parts(SHAPES[name], name === 'truck');
      const meshes = (
        [
          [g.body, m.paint],
          [g.glass, m.glass],
          [g.wheels, m.tyre],
          [g.rims, m.rim],
          [g.tail, tailMat],
          [g.head, headMat],
        ] as const
      ).map(([geo, mat]) => {
        const mesh = new THREE.InstancedMesh(geo, mat, MAX_PER_KIND);
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return mesh;
      });
      this.kinds.push({ meshes, paint: meshes[0], n: 0, tailY: g.tailY, headY: g.headY });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.glowPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.glowCol, 3));
    this.glow = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 1.15, map: radialTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6 }),
    );
    this.glow.frustumCulled = false;
    this.group.add(this.glow);
    // blinkers and brake flares get their own, brighter dots
    const ag = new THREE.BufferGeometry();
    ag.setAttribute('position', new THREE.BufferAttribute(this.amberPos, 3));
    this.amber = new THREE.Points(
      ag,
      new THREE.PointsMaterial({ size: 1.5, map: radialTexture(), color: new THREE.Color(7, 2.8, 0.1), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.amber.frustumCulled = false;
    this.group.add(this.amber);
  }

  begin() {
    for (const k of this.kinds) k.n = 0;
    this.glowCount = 0;
    this.amberCount = 0;
  }

  /** signal: which blinker is lit right now (-1 left, 1 right, 0 none). */
  add(kind: number, color: number, x: number, y: number, z: number, yaw: number, pitch: number, braking = false, signal = 0) {
    const k = this.kinds[kind];
    if (k.n >= MAX_PER_KIND) return;
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(-pitch, yaw, 0, 'YXZ');
    this.dummy.updateMatrix();
    for (const mesh of k.meshes) mesh.setMatrixAt(k.n, this.dummy.matrix);
    k.paint.setColorAt(k.n, this.color.setHex(COLORS[color]));
    k.n++;

    const half = TRAFFIC_KINDS[kind].length / 2;
    const side = TRAFFIC_KINDS[kind].width / 2 - 0.36;
    for (const [lz, ly, r, g, b] of [
      [-half - 0.1, k.tailY, braking ? 3.5 : 1, 0.04, 0.06],
      [half + 0.1, k.headY, 0.65, 0.7, 0.8],
    ]) {
      for (const s of [-side, side]) {
        this.v.set(s, ly, lz).applyMatrix4(this.dummy.matrix);
        this.v.toArray(this.glowPos, this.glowCount * 3);
        this.glowCol.set([r, g, b], this.glowCount * 3);
        this.glowCount++;
      }
    }
    // the model's local +x is the driver's left
    if (signal) {
      for (const lz of [-half - 0.15, half + 0.15]) {
        if (this.amberCount >= 600) break;
        this.v.set(-signal * (side + 0.3), k.tailY + 0.05, lz).applyMatrix4(this.dummy.matrix);
        this.v.toArray(this.amberPos, this.amberCount++ * 3);
      }
    }
  }

  end() {
    for (const k of this.kinds) {
      for (const mesh of k.meshes) {
        mesh.count = k.n;
        mesh.instanceMatrix.needsUpdate = true;
      }
      if (k.paint.instanceColor) k.paint.instanceColor.needsUpdate = true;
    }
    this.amber.geometry.setDrawRange(0, this.amberCount);
    this.amber.geometry.attributes.position.needsUpdate = true;
    this.glow.geometry.setDrawRange(0, this.glowCount);
    this.glow.geometry.attributes.position.needsUpdate = true;
    this.glow.geometry.attributes.color.needsUpdate = true;
  }
}
