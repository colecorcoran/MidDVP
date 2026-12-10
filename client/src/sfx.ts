// Every effect is generated here from maths and noise: original work, no audio files.
export type Sample =
  | 'whoosh' | 'thump' | 'chime' | 'cash' | 'lock' | 'fail' | 'ignite' | 'puff' | 'crunch' | 'glass' | 'knock'
  | 'beep' | 'go' | 'fanfare' | 'hover' | 'click';

const TAU = Math.PI * 2;
const noise = () => Math.random() * 2 - 1;
const sine = (f: number, t: number) => Math.sin(TAU * f * t);
/** quick attack, exponential tail */
const hit = (t: number, attack: number, decay: number) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));

/** One-pole low-pass, used as a stateful filter. */
function lowpass(rate: number) {
  let y = 0;
  return (x: number, cutoff: number) => (y += (1 - Math.exp((-TAU * cutoff) / rate)) * (x - y));
}

/** Render a mono buffer and normalise it to a safe peak. */
function render(ctx: AudioContext, seconds: number, peak: number, make: (rate: number) => (t: number) => number) {
  const rate = 24000; // plenty for effects, and quick to generate
  const buffer = ctx.createBuffer(1, Math.ceil(seconds * rate), rate);
  const data = buffer.getChannelData(0);
  const sample = make(rate);
  let max = 1e-6;
  for (let i = 0; i < data.length; i++) {
    data[i] = sample(i / rate);
    max = Math.max(max, Math.abs(data[i]));
  }
  const fade = Math.min(data.length, rate * 0.006);
  for (let i = 0; i < data.length; i++) data[i] *= (peak / max) * Math.min(1, (data.length - i) / fade);
  return buffer;
}

/** Air rushing past: band of noise that swells, then falls in pitch. */
const whoosh = (rate: number) => {
  const a = lowpass(rate);
  const b = lowpass(rate);
  return (t: number) => {
    const cutoff = t < 0.09 ? 600 + t * 42000 : 4400 * Math.exp(-(t - 0.09) / 0.13) + 250;
    const x = noise();
    return (a(x, cutoff) - b(x, cutoff * 0.25)) * (t < 0.09 ? (t / 0.09) ** 2 : Math.exp(-(t - 0.09) / 0.11));
  };
};

/** Struck bell: a note plus bright, slightly inharmonic partials. */
const bell = (f: number, t: number, decay: number) =>
  hit(t, 0.004, decay) * sine(f, t) + 0.45 * hit(t, 0.003, decay * 0.55) * sine(f * 2.01, t) + 0.22 * hit(t, 0.002, decay * 0.3) * sine(f * 3.98, t);

const notes = (list: number[], gap: number, decay: number) => () => (t: number) =>
  list.reduce((sum, f, i) => (t > i * gap ? sum + bell(f, t - i * gap, decay) : sum), 0);

export function buildSamples(ctx: AudioContext): Record<Sample, AudioBuffer> {
  return {
    whoosh: render(ctx, 0.45, 0.8, whoosh),
    thump: render(ctx, 0.5, 0.95, (rate) => {
      const click = lowpass(rate);
      let phase = 0;
      return (t) => {
        phase += (TAU * (42 + 110 * Math.exp(-t / 0.045))) / rate;
        return Math.tanh(Math.sin(phase) * 2.2) * hit(t, 0.003, 0.13) + click(noise(), 1800) * hit(t, 0.001, 0.015) * 1.4;
      };
    }),
    chime: render(ctx, 0.9, 0.6, () => (t) => bell(880, t, 0.28) + (t > 0.045 ? 0.5 * bell(1318.5, t - 0.045, 0.22) : 0)),
    cash: render(ctx, 0.55, 0.5, (rate) => {
      const low = lowpass(rate);
      return (t) => {
        const x = noise();
        const ka = (x - low(x, 3000)) * hit(t, 0.001, 0.02); // drawer clack
        const ching = t > 0.09 ? bell(2093, t - 0.09, 0.13) + bell(2637, t - 0.09, 0.15) + bell(3520, t - 0.09, 0.09) : 0;
        return ka * 1.5 + ching * 0.55;
      };
    }),
    lock: render(ctx, 0.8, 0.7, () => (t) => {
      const latch = (sine(310, t) + noise() * 0.5) * hit(t, 0.001, 0.025);
      return latch + (t > 0.07 ? bell(659, t - 0.07, 0.25) + bell(988, t - 0.07, 0.3) + bell(1319, t - 0.07, 0.22) : 0) * 0.5;
    }),
    fail: render(ctx, 0.75, 0.6, (rate) => {
      let phase = 0;
      const soft = lowpass(rate);
      return (t) => {
        const f = [392, 311, 233, 155][Math.min(3, Math.floor(t / 0.13))] * (1 - t * 0.08);
        phase = (phase + f / rate) % 1;
        return soft(phase * 2 - 1, 1500) * hit(t % 0.13, 0.008, t > 0.39 ? 0.3 : 0.12) * (t > 0.39 ? Math.exp(-(t - 0.39) / 0.12) : 1);
      };
    }),
    ignite: render(ctx, 0.7, 0.85, (rate) => {
      const low = lowpass(rate);
      let phase = 0;
      return (t) => {
        phase += (TAU * (70 + 160 * Math.exp(-t / 0.2))) / rate;
        return low(noise(), 500 + 7000 * Math.exp(-t / 0.16)) * hit(t, 0.02, 0.22) * 1.6 + Math.sin(phase) * hit(t, 0.004, 0.14);
      };
    }),
    puff: render(ctx, 0.35, 0.45, (rate) => {
      const a = lowpass(rate);
      return (t) => a(noise(), 2600 * Math.exp(-t / 0.1) + 200) * hit(t, 0.012, 0.08);
    }),
    crunch: render(ctx, 1.1, 0.95, (rate) => {
      const low = lowpass(rate);
      let grain = 0;
      return (t) => {
        if (Math.random() < 0.004) grain = noise();
        const metal = sine(173, t) * 0.5 + sine(421, t) * 0.35 + sine(1087, t) * 0.25 + sine(2311, t) * 0.18;
        return Math.tanh((low(noise(), 900) * 3 + grain * 1.3 + metal) * 1.8) * hit(t, 0.002, 0.2) + sine(55, t) * hit(t, 0.002, 0.28);
      };
    }),
    glass: render(ctx, 1.1, 0.55, () => {
      const shards = Array.from({ length: 60 }, () => [Math.random() ** 2 * 0.55, 2500 + Math.random() * 7000, 0.015 + Math.random() * 0.05]);
      return (t) => shards.reduce((sum, [at, f, d]) => (t > at && t < at + d * 5 ? sum + sine(f, t - at) * Math.exp(-(t - at) / d) : sum), noise() * hit(t, 0.001, 0.04) * 4);
    }),
    knock: render(ctx, 0.35, 0.8, (rate) => {
      const low = lowpass(rate);
      return (t) => low(noise(), 1200) * hit(t, 0.001, 0.05) * 2 + sine(95, t) * hit(t, 0.002, 0.08) + sine(640, t) * hit(t, 0.001, 0.03) * 0.4;
    }),
    beep: render(ctx, 0.22, 0.55, () => (t) => (sine(587, t) + 0.3 * sine(1174, t)) * hit(t, 0.006, 0.09)),
    go: render(ctx, 0.9, 0.75, () => (t) => (sine(1174, t) + 0.5 * sine(587, t) + 0.3 * sine(1760, t)) * hit(t, 0.008, 0.35)),
    fanfare: render(ctx, 2.2, 0.7, notes([523, 659, 784, 1047, 784, 1047, 1319], 0.14, 0.45)),
    hover: render(ctx, 0.05, 0.2, () => (t) => sine(1900, t) * hit(t, 0.002, 0.012)),
    click: render(ctx, 0.12, 0.4, () => (t) => sine(t < 0.035 ? 900 : 1500, t) * hit(t, 0.002, 0.035)),
  };
}

/** A seamless noise loop for rain, wind, nitro roar and the like. */
export function noiseLoop(ctx: AudioContext) {
  return render(ctx, 3, 0.9, () => () => noise());
}
