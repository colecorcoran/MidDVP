// Sound effects and engine. Everything runs through one limited bus with its own volume.
import { buildSamples, noiseLoop, type Sample } from './sfx.ts';

interface Play {
  gain?: number;
  rate?: number;
  /** playback rate to glide to, for a Doppler drop */
  to?: number;
  pan?: number;
  delay?: number;
  jitter?: number;
}

/** Pentatonic steps, so a long chain climbs like a melody. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private samples!: Record<Sample, AudioBuffer>;
  private noise!: AudioBuffer;
  private readonly voices = new Map<string, number[]>();
  private engine: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private loops!: Record<'road' | 'wind' | 'roar' | 'hiss' | 'grind' | 'screech', GainNode>;
  private wasBoosting = false;
  private muted = false;
  volume = 0.7;

  get context() {
    return this.ctx;
  }
  get isMuted() {
    return this.muted;
  }

  setVolume(volume: number) {
    this.volume = volume;
    if (this.ctx) this.master.gain.value = this.muted ? 0 : volume;
  }
  toggleMute() {
    this.muted = !this.muted;
    this.setVolume(this.volume);
  }

  /** Browsers only allow audio after a key press or click. */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    // the limiter stops stacked effects from clipping
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.15;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(limiter);
    this.setVolume(this.volume);
    this.samples = buildSamples(ctx);
    this.noise = noiseLoop(ctx);

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.engine = (['sawtooth', 'square', 'sawtooth'] as OscillatorType[]).map((type) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.connect(this.engineFilter);
      osc.start();
      return osc;
    });

    this.loop('highpass', 3500, 0.07); // rain on the roof
    this.loop('lowpass', 500, 0.09);
    this.loops = {
      road: this.loop('bandpass', 900),
      wind: this.loop('bandpass', 380),
      roar: this.loop('lowpass', 420),
      hiss: this.loop('highpass', 2600),
      grind: this.loop('bandpass', 2100, 0, 38),
      screech: this.loop('bandpass', 1500, 0, 23, 14),
    };
  }

  /** Looping filtered noise, optionally roughened by a fast wobble. */
  private loop(type: BiquadFilterType, freq: number, volume = 0, wobble = 0, q = 1): GainNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    if (wobble) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.type = 'square';
      lfo.frequency.value = wobble;
      depth.gain.value = freq * 0.18;
      lfo.connect(depth).connect(filter.frequency);
      lfo.start();
    }
    src.connect(filter).connect(gain).connect(this.master);
    src.start(0, Math.random() * 2);
    return gain;
  }

  /** At most three copies of a sound at once, each slightly different in pitch. */
  private play(name: Sample, { gain = 1, rate = 1, to, pan = 0, delay = 0, jitter = 0.04 }: Play = {}, key: string = name) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const length = this.samples[name].duration / rate;
    const live = (this.voices.get(key) ?? []).filter((end) => end > t);
    if (live.length >= 3) return;
    live.push(t + length);
    this.voices.set(key, live);
    const src = ctx.createBufferSource();
    src.buffer = this.samples[name];
    const r = rate * (1 + (Math.random() - 0.5) * 2 * jitter);
    src.playbackRate.setValueAtTime(r, t);
    if (to) src.playbackRate.exponentialRampToValueAtTime(to, t + length * 0.8);
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(g).connect(p).connect(this.master);
    src.start(t);
  }

  update(speed: number, throttle: number, boosting: boolean, active: boolean, scraping = false, skid = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const set = (param: AudioParam, value: number, smooth = 0.08) => param.setTargetAtTime(value, t, smooth);
    const gears = [0, 16, 30, 45, 61, 78, 120];
    let gear = 0;
    while (speed > gears[gear + 1]) gear++;
    const rev = (speed - gears[gear]) / (gears[gear + 1] - gears[gear]);
    const freq = 48 + rev * 62 + gear * 7 + (boosting ? 25 : 0);
    [1, 0.5, 2.01].forEach((m, i) => set(this.engine[i].frequency, freq * m, 0.05));
    set(this.engineFilter.frequency, 260 + throttle * 700 + speed * 6);
    set(this.engineGain.gain, active ? 0.07 + throttle * 0.05 : 0, 0.1);
    const fast = Math.min(1, speed / 106);
    set(this.loops.road.gain, active ? fast * 0.22 : 0, 0.15);
    set(this.loops.wind.gain, active ? fast * fast * 0.55 : 0, 0.2);
    const boost = active && boosting;
    set(this.loops.roar.gain, boost ? 0.75 : 0, 0.06);
    set(this.loops.hiss.gain, boost ? 0.14 : 0, 0.06);
    set(this.loops.grind.gain, active && scraping ? 0.35 : 0, 0.03);
    set(this.loops.screech.gain, active ? Math.min(1, skid) * 0.3 : 0, 0.05);
    if (boost && !this.wasBoosting) this.play('ignite', { gain: 0.8 });
    if (!boost && this.wasBoosting) this.play('puff', { gain: 0.7 });
    this.wasBoosting = boost;
  }

  /** The big one: a whoosh on each side, a thump, a climbing chime and the till. */
  split(chain: number) {
    for (const side of [-1, 1]) this.play('whoosh', { gain: 0.8, pan: side * 0.9, rate: 1.25, to: 0.75, delay: side > 0 ? 0.015 : 0 }, `split${side}`);
    this.play('thump', { gain: 0.95 });
    this.chime(chain, 1);
    this.play('cash', { gain: 0.55, delay: 0.13 });
  }

  nearMiss(chain: number, side: number) {
    this.play('whoosh', { gain: 0.6, pan: side * 0.85, rate: 1.7, to: 1.1 });
    this.chime(chain, 0.35);
  }

  private chime(chain: number, gain: number) {
    const step = SCALE[Math.min(SCALE.length - 1, Math.max(0, chain - 1))];
    this.play('chime', { gain, rate: 0.75 * 2 ** (step / 12), jitter: 0 });
  }

  /** A vehicle going by. Heavier ones are louder and deeper. */
  pass(side: number, heavy: boolean, closeness: number) {
    const rate = heavy ? 0.55 : 0.95;
    this.play('whoosh', { gain: (heavy ? 0.65 : 0.3) * closeness, pan: side * 0.8, rate: rate * 1.15, to: rate * 0.7, jitter: 0.1 }, 'pass');
  }

  bank() {
    this.play('lock', { gain: 0.8 });
  }
  lost() {
    this.play('fail', { gain: 0.8, delay: 0.1 });
  }
  hit() {
    this.play('knock', { gain: 0.95 });
  }
  crash() {
    this.play('crunch', { gain: 1 });
    this.play('glass', { gain: 0.8, delay: 0.05 });
  }
  /** Dry click: the nitro tank is empty. */
  empty() {
    this.play('click', { gain: 1, rate: 0.45, jitter: 0 });
  }
  countdown() {
    this.play('beep', { gain: 0.8, jitter: 0 });
  }
  go() {
    this.play('go', { gain: 0.9, jitter: 0 });
  }
  fanfare() {
    this.play('fanfare', { gain: 0.8, jitter: 0 });
  }
  hover() {
    this.play('hover', { gain: 0.8 });
  }
  click() {
    this.play('click', { gain: 0.8 });
  }
  thunder() {
    this.play('crunch', { gain: 0.5, rate: 0.22, delay: 0.6 }, 'thunder');
    this.play('crunch', { gain: 0.35, rate: 0.16, delay: 1.4 }, 'thunder');
  }
}
