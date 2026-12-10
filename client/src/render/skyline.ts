// Downtown Toronto as a landmark you can always steer toward.
// It is drawn along the true compass bearing at a fixed distance, and grows as you get closer.
import * as THREE from 'three';
import type { Road, RoadFrame } from '@middvp/shared';
import type { RoadData } from '../data.ts';
import { glowPoints, radialTexture } from './sprites.ts';

const DISTANCE = 2200;
const frame = {} as RoadFrame;

function seeded(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}

const neon = (r: number, g: number, b: number) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), fog: false });

export class Skyline {
  readonly group = new THREE.Group();
  private readonly glow = { value: 1 };
  private yaw = 0;
  private placed = false;
  private readonly materials: THREE.MeshBasicMaterial[] = [];

  constructor(private readonly landmarks: RoadData['landmarks']) {
    const rand = seeded(9);
    const cyan = neon(0.25, 1.7, 2.1);
    const pink = neon(2.1, 0.35, 1.2);
    const gold = neon(2.2, 1.3, 0.35);
    const red = neon(2.6, 0.25, 0.3);
    const concrete = neon(0.085, 0.105, 0.19);
    this.materials.push(cyan, pink, gold, red, concrete);
    const edges = [cyan, pink, gold, cyan];

    const windows = new THREE.ShaderMaterial({
      uniforms: { uGlow: this.glow },
      vertexShader: /* glsl */ `
        varying vec3 vP, vN;
        varying float vSeed;
        void main() {
          vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vP = position * size;
          vN = normal;
          vSeed = fract(instanceMatrix[3].x * 0.0137);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uGlow;
        varying vec3 vP, vN;
        varying float vSeed;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        void main() {
          vec3 color = vec3(0.022, 0.03, 0.065) + vec3(0.09, 0.05, 0.05) * exp(-vP.y / 90.0);
          if (abs(vN.y) < 0.5) {
            vec2 uv = vec2(abs(vN.x) > 0.5 ? vP.z : vP.x, vP.y) / vec2(7.0, 8.0);
            vec2 id = floor(uv), f = fract(uv);
            float pane = step(0.2, f.x) * step(f.x, 0.8) * step(0.25, f.y) * step(f.y, 0.75);
            float r = hash(id + vSeed * 91.0);
            vec3 tint = mix(vec3(1.3, 0.85, 0.4), vec3(0.6, 0.95, 1.4), step(0.85, r));
            color += tint * pane * step(0.58, r) * (0.4 + 0.6 * hash(id + 5.0));
          }
          gl_FragColor = vec4(color * uGlow, 1.0);
        }`,
    });

    // towers: local x is left-right as seen from the north, z comes toward the viewer
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const towers: [number, number, number, number, number][] = [
      // x, z, width, depth, height  (the recognisable bank towers first)
      [-60, 20, 52, 52, 298], [20, -20, 46, 46, 275], [-150, 0, 48, 40, 261], [90, 30, 40, 40, 239],
      [-250, -30, 44, 44, 227], [-10, 70, 34, 34, 210], [-340, 40, 42, 36, 196],
    ];
    for (let i = 0; i < 90; i++) {
      const x = -620 + rand() * 750;
      const middle = 1 - Math.min(1, Math.abs(x + 150) / 520);
      towers.push([x, -80 + rand() * 190, 22 + rand() * 30, 22 + rand() * 24, 50 + rand() * 70 + middle * rand() * 120]);
    }
    for (let i = 0; i < 14; i++) towers.push([260 + rand() * 330, rand() * 100 - 40, 24 + rand() * 24, 26, 45 + rand() * 80]);
    const mesh = new THREE.InstancedMesh(box, windows, towers.length);
    const dummy = new THREE.Object3D();
    towers.forEach(([x, z, w, d, h], i) => {
      dummy.position.set(x, 0, z);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      // neon outlines on the taller ones
      if (h > 150) {
        const m = edges[i % edges.length];
        for (const side of [-1, 1]) this.add(new THREE.BoxGeometry(2.2, h, 2.2), m, x + (side * w) / 2, h / 2, z + d / 2);
        this.add(new THREE.BoxGeometry(w, 3, 2.2), m, x, h, z + d / 2);
        if (h > 230) this.add(new THREE.CylinderGeometry(1.2, 1.2, 45, 5), red, x, h + 22, z);
      }
    });
    this.group.add(mesh);

    // CN Tower
    const cx = 205;
    this.add(new THREE.CylinderGeometry(6, 19, 340, 6), concrete, cx, 170, 0);
    for (const side of [-1, 1]) {
      const rib = this.add(new THREE.CylinderGeometry(0.9, 1.6, 340, 4), cyan, cx + side * 12, 170, 14);
      rib.rotation.z = side * 0.037;
    }
    this.add(new THREE.CylinderGeometry(34, 20, 22, 24), concrete, cx, 346, 0);
    this.add(new THREE.CylinderGeometry(35, 35, 7, 24), pink, cx, 358, 0);
    this.add(new THREE.CylinderGeometry(31, 35, 7, 24), gold, cx, 366, 0);
    this.add(new THREE.CylinderGeometry(20, 29, 10, 24), concrete, cx, 375, 0);
    this.add(new THREE.CylinderGeometry(5, 8, 75, 8), concrete, cx, 416, 0);
    this.add(new THREE.CylinderGeometry(13, 11, 14, 16), cyan, cx, 448, 0);
    this.add(new THREE.CylinderGeometry(1.4, 4, 110, 6), concrete, cx, 510, 0);
    this.add(new THREE.SphereGeometry(4, 8, 8), red, cx, 568, 0);

    // Rogers Centre dome with lit ribs
    const rx = 355;
    this.add(new THREE.CylinderGeometry(105, 105, 40, 32), neon(0.16, 0.19, 0.3), rx, 20, 30);
    this.add(new THREE.SphereGeometry(105, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), neon(0.42, 0.48, 0.62), rx, 40, 30).scale.y = 0.62;
    for (let i = 0; i < 4; i++) {
      const rib = this.add(new THREE.TorusGeometry(106, 1.5, 5, 40, Math.PI), cyan, rx, 40, 30);
      rib.rotation.y = (i * Math.PI) / 4;
      rib.scale.y = 0.62;
    }
    this.add(new THREE.TorusGeometry(107, 2.4, 5, 48), gold, rx, 40, 30).rotation.x = Math.PI / 2;

    // pod and antenna glow
    const dots = glowPoints([cx, 362, 20, cx, 448, 12, cx, 568, 5], [1.4, 0.35, 0.8, 0.3, 0.9, 1.3, 1.6, 0.2, 0.2], 190, radialTexture(), 0.8);
    (dots.material as THREE.PointsMaterial).fog = false;
    this.group.add(dots);

    // soft city haze behind it all
    const haze = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: radialTexture(), color: 0x8a4a78, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    haze.scale.set(1900, 800, 1);
    haze.position.set(0, 130, -160);
    this.group.add(haze);
  }

  private add(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    return mesh;
  }

  update(camera: THREE.Camera, road: Road, s: number, time: number, dt: number) {
    const [x, z] = this.landmarks.downtown;
    const dx = x - camera.position.x;
    const dz = z - camera.position.z;
    const real = Math.hypot(dx, dz);
    const near = THREE.MathUtils.clamp(1 - (real - 600) / 11000, 0, 1);
    // Follow the true bearing, but when the road points downtown-ish keep it in the windshield.
    let bearing = Math.atan2(dx, dz);
    const f = road.frame(s, frame);
    const heading = Math.atan2(f.tx, f.tz);
    const off = Math.atan2(Math.sin(bearing - heading), Math.cos(bearing - heading));
    if (Math.abs(off) < 2) bearing = heading + THREE.MathUtils.clamp(off, -0.5, 0.5);
    const turn = Math.atan2(Math.sin(bearing - this.yaw), Math.cos(bearing - this.yaw));
    this.yaw += this.placed ? turn * Math.min(1, dt * 1.2) : turn;
    this.placed = true;

    const dist = Math.min(DISTANCE, real);
    this.group.position.set(camera.position.x + Math.sin(this.yaw) * dist, camera.position.y - 25, camera.position.z + Math.cos(this.yaw) * dist);
    this.group.rotation.y = this.yaw + Math.PI;
    const size = (0.85 + near * 0.95) * (dist / DISTANCE);
    this.group.scale.setScalar(size);
    const bright = 0.8 + near * 0.5;
    this.glow.value = bright * (1 + Math.sin(time * 0.7) * 0.03);
  }
}
