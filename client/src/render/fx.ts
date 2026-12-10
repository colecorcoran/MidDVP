// Rain, tyre spray and sparks.
import * as THREE from 'three';
import { shared, COMMON } from './shaders.ts';
import { radialTexture } from './sprites.ts';

export class Rain {
  readonly object: THREE.LineSegments;
  private readonly uniforms = {
    ...shared,
    uCamPos: { value: new THREE.Vector3() },
    uDrift: { value: new THREE.Vector3() },
    uStreak: { value: new THREE.Vector3(0, -0.5, 0) },
  };
  private readonly drift = new THREE.Vector3();

  constructor(drops = 9000) {
    const seed = new Float32Array(drops * 6);
    const end = new Float32Array(drops * 2);
    const pos = new Float32Array(drops * 6);
    for (let i = 0; i < drops; i++) {
      const r = [Math.random(), Math.random(), Math.random()];
      seed.set([...r, ...r], i * 6);
      end[i * 2 + 1] = 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        attribute float aEnd;
        uniform vec3 uCamPos, uDrift, uStreak;
        varying float vA;
        const vec3 BOX = vec3(44.0, 24.0, 60.0);
        void main() {
          vec3 p = aSeed * BOX + uDrift;
          p = mod(p - uCamPos + BOX * 0.5, BOX) - BOX * 0.5 + uCamPos;
          p += uStreak * aEnd * (0.6 + aSeed.x * 0.8);
          float dist = distance(p, cameraPosition);
          vA = (1.0 - aEnd) * smoothstep(1.2, 5.0, dist) * (1.0 - smoothstep(14.0, 32.0, dist));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${COMMON}
        varying float vA;
        void main() {
          gl_FragColor = vec4(vec3(0.5, 0.6, 0.8) * vA * (0.32 + uFlash), 1.0);
        }`,
    });
    this.object = new THREE.LineSegments(geo, mat);
    this.object.frustumCulled = false;
  }

  /** 0..1: how far speed drags the drops into lines. */
  stretch = 0;

  update(dt: number, camera: THREE.Camera, camVelocity: THREE.Vector3) {
    this.drift.y -= 17 * dt;
    this.drift.x += 2.5 * dt;
    this.drift.y %= 24;
    this.drift.x %= 44;
    this.uniforms.uDrift.value.copy(this.drift);
    this.uniforms.uCamPos.value.copy(camera.position);
    // streaks lean with how fast the rain moves relative to the camera
    this.uniforms.uStreak.value.set(2.5, -17, 0).addScaledVector(camVelocity, -0.55 - this.stretch * 0.1).multiplyScalar(0.032 + this.stretch * 0.006);
  }
}

/** A pool of short-lived particles, used for spray and sparks. */
export class Particles {
  readonly object: THREE.Points;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly base: Float32Array;
  private next = 0;

  constructor(
    private readonly count: number,
    size: number,
    private readonly gravity: number,
    private readonly maxLife: number,
  ) {
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.base = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.object = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size, map: radialTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.object.frustumCulled = false;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, spread: number, r: number, g: number, b: number) {
    const i = this.next;
    this.next = (this.next + 1) % this.count;
    const k = i * 3;
    this.pos.set([p.x, p.y, p.z], k);
    this.vel.set(
      [v.x + (Math.random() - 0.5) * spread, v.y + Math.random() * spread * 0.5, v.z + (Math.random() - 0.5) * spread],
      k,
    );
    this.base.set([r, g, b], k);
    this.life[i] = this.maxLife * (0.6 + Math.random() * 0.4);
  }

  update(dt: number) {
    for (let i = 0; i < this.count; i++) {
      const k = i * 3;
      if (this.life[i] <= 0) {
        this.col[k] = this.col[k + 1] = this.col[k + 2] = 0;
        continue;
      }
      this.life[i] -= dt;
      this.vel[k + 1] -= this.gravity * dt;
      const fade = Math.max(0, this.life[i] / this.maxLife);
      for (let j = 0; j < 3; j++) {
        this.pos[k + j] += this.vel[k + j] * dt;
        this.col[k + j] = this.base[k + j] * fade;
      }
    }
    this.object.geometry.attributes.position.needsUpdate = true;
    this.object.geometry.attributes.color.needsUpdate = true;
  }
}
