// Renderer, lights, reflections and post-processing.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FOG_COLOR } from './shaders.ts';

const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uBoost: { value: 0 },
    uSpeed: { value: 0 },
    uHit: { value: 0 },
    uAspect: { value: 1 },
    uLines: { value: 0 },
    uPulse: { value: 0 },
  },
  defines: { TAPS: 8 },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uBoost, uSpeed, uHit, uAspect, uLines, uPulse;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }

    // raindrops sitting on the lens: each cell now and then holds a drop that refracts
    vec2 drops(vec2 uv, float scale, float rate, out float mask) {
      vec2 g = uv * vec2(uAspect, 1.0) * scale;
      vec2 id = floor(g);
      float t = uTime * rate + hash(id) * 10.0;
      float n = floor(t);
      vec2 c = vec2(hash(id + n), hash(id + n + 7.0)) * 0.6 + 0.2;
      vec2 d = fract(g) - c;
      float r = 0.07 + 0.1 * hash(id + n + 3.0);
      float on = step(0.78, hash(id + n + 11.0)) * (1.0 - fract(t));
      mask = smoothstep(r, r * 0.5, length(d)) * on;
      return -d * mask * 0.9 / scale;
    }

    void main() {
      float m1, m2;
      vec2 uv = vUv + drops(vUv, 9.0, 0.35, m1) + drops(vUv + 3.7, 17.0, 0.6, m2);
      vec2 c = uv - vec2(0.5, 0.48);
      float edge = dot(c, c);
      float blur = (uBoost * 0.045 + max(uSpeed - 0.6, 0.0) * 0.02) * smoothstep(0.03, 0.35, edge);
      float ca = 0.0016 + uBoost * 0.006 + uHit * 0.012 + uPulse * 0.016;
      vec3 col = vec3(0.0);
      for (int i = 0; i < TAPS; i++) {
        vec2 p = uv - c * blur * float(i) / float(TAPS - 1);
        col += vec3(texture2D(tDiffuse, p - c * ca).r, texture2D(tDiffuse, p).g, texture2D(tDiffuse, p + c * ca).b);
      }
      col /= float(TAPS);
      col += (m1 + m2) * 0.025;
      // speed particles tearing in from the edges
      vec2 q = (vUv - vec2(0.5, 0.52)) * vec2(uAspect, 1.0);
      float rad = length(q);
      for (int layer = 0; layer < 2; layer++) {
        float bins = layer == 0 ? 120.0 : 210.0;
        float a = (atan(q.y, q.x) / 6.28318 + 0.5) * bins;
        float id = floor(a) + float(layer) * 517.0;
        float h = hash(vec2(id, 3.7));
        float run = fract(h * 9.0 + uTime * (1.4 + h * 1.8) - rad * (1.1 - uLines * 0.55));
        float thin = 1.0 - smoothstep(0.08, 0.5, abs(fract(a) - 0.5));
        float streak = smoothstep(1.0 - 0.1 - uLines * 0.28, 1.0, run) * thin;
        float on = step(1.0 - uLines * 0.55, hash(vec2(id, floor(uTime * 6.0 + h * 9.0))));
        col += mix(vec3(0.5, 0.65, 0.95), vec3(0.35, 0.75, 1.5), uBoost) * streak * on * uLines
          * smoothstep(0.42, 0.95, rad) * 0.28;
      }
      col *= 1.0 - edge * 0.75;
      col += vec3(0.1, 0.2, 0.3) * uPulse * (0.25 + edge * 1.5);
      col = mix(col, col * vec3(1.6, 0.5, 0.45), uHit * smoothstep(0.05, 0.4, edge));
      col += vec3(0.02, 0.08, 0.16) * uBoost * smoothstep(0.1, 0.45, edge);
      col += (hash(vUv * 731.0 + fract(uTime)) - 0.5) * 0.025;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

// One invalid pixel would be smeared across the whole screen by bloom, so drop them first.
const CleanShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: LensShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      bool bad = any(isnan(c)) || any(isinf(c));
      gl_FragColor = bad ? vec4(0.0, 0.0, 0.0, 1.0) : c;
    }`,
};

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.3, 9000);
  private readonly composer: EffectComposer;
  private readonly lens: ShaderPass;
  private readonly bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.62, 0.55, 0.85);
  /** Phones only: 0 is the normal phone preset; higher is lighter, used when frames drop. */
  tier = 0;

  constructor(
    container: HTMLElement,
    private readonly mobile = false,
  ) {
    this.lens = new ShaderPass({ ...LensShader, defines: { TAPS: mobile ? 3 : 8 } });
    this.renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    this.scene.fog = new THREE.FogExp2(FOG_COLOR.getHex(), 0.0042);
    this.scene.add(new THREE.HemisphereLight(0x5a6f9e, 0x2a1a0e, 1.4));
    const key = new THREE.DirectionalLight(0xffb066, 0.9);
    key.position.set(-0.4, 1, 0.3);
    this.scene.add(key);
    this.scene.environment = this.environment();

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: mobile ? 0 : 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new ShaderPass(CleanShader));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(this.lens);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** A little night street to reflect in car paint and glass. */
  private environment() {
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x0a0f1d);
    const panel = (color: THREE.Color, w: number, h: number, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color }));
      mesh.position.set(x, y, z);
      mesh.lookAt(0, 0, 0);
      env.add(mesh);
    };
    for (let i = -3; i <= 3; i++) panel(new THREE.Color(14, 7, 2), 1.2, 0.6, -6, 7, i * 7);
    panel(new THREE.Color(0.5, 0.65, 1.2), 30, 3, 0, 12, -14);
    panel(new THREE.Color(0.35, 0.2, 0.18), 60, 4, 0, 1, -25);
    panel(new THREE.Color(1.5, 1.7, 2.4), 8, 1, 10, 4, 6);
    panel(new THREE.Color(0.03, 0.035, 0.05), 80, 80, 0, -6, 0.01);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const texture = pmrem.fromScene(env, 0.02).texture;
    pmrem.dispose();
    return texture;
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.lens.uniforms.uAspect.value = w / h;
  }

  low = false;

  pulse(amount: number) {
    this.lens.uniforms.uPulse.value = amount;
  }

  setQuality(low: boolean) {
    this.low = low;
    this.apply();
  }

  /** Step down one level of detail. False once there is nothing left to drop. */
  degrade() {
    if (this.tier >= 3) return false;
    this.tier++;
    this.apply();
    return true;
  }

  private apply() {
    const full = Math.min(window.devicePixelRatio, 1.5);
    const phone = [Math.min(full, 1.35), 1, 0.8, 0.65][Math.max(this.tier, this.low ? 1 : 0)];
    this.renderer.setPixelRatio(this.mobile ? Math.min(full, phone) : this.low ? 1 : full);
    this.bloom.enabled = !this.mobile || this.tier < 2;
    this.resize();
  }

  render(time: number, boost: number, speed: number, hit: number, lines: number) {
    this.lens.uniforms.uLines.value = this.low ? lines * 0.4 : lines;
    const u = this.lens.uniforms;
    u.uTime.value = time;
    u.uBoost.value = boost;
    u.uSpeed.value = speed;
    u.uHit.value = hit;
    this.composer.render();
  }
}
