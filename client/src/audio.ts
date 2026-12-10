// All sound is synthesised, so there are no audio files to load.
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private engine: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private road!: GainNode;
  private boost!: GainNode;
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

  /** Browsers only allow audio after a key press. */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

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

    // rain: bright hiss plus a low wash
    this.loop('highpass', 3500, 0.07);
    this.loop('lowpass', 500, 0.09);
    this.road = this.loop('bandpass', 900, 0);
    this.boost = this.loop('bandpass', 420, 0);
  }

  private loop(type: BiquadFilterType, freq: number, volume: number): GainNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    src.connect(filter).connect(gain).connect(this.master);
    src.start(0, Math.random());
    return gain;
  }

  update(speed: number, throttle: number, boosting: boolean, active: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const gears = [0, 16, 30, 45, 61, 78, 120];
    let gear = 0;
    while (speed > gears[gear + 1]) gear++;
    const rev = (speed - gears[gear]) / (gears[gear + 1] - gears[gear]);
    const freq = 48 + rev * 62 + gear * 7 + (boosting ? 25 : 0);
    [1, 0.5, 2.01].forEach((m, i) => this.engine[i].frequency.setTargetAtTime(freq * m, t, 0.05));
    this.engineFilter.frequency.setTargetAtTime(260 + throttle * 700 + speed * 6, t, 0.08);
    this.engineGain.gain.setTargetAtTime(active ? 0.09 + throttle * 0.07 : 0, t, 0.1);
    this.road.gain.setTargetAtTime(active ? Math.min(0.3, speed / 260) : 0, t, 0.15);
    this.boost.gain.setTargetAtTime(active && boosting ? 0.7 : 0, t, 0.08);
  }

  private burst(type: BiquadFilterType, from: number, to: number, volume: number, length: number, delay = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + Math.min(0.05, length / 4));
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + length + 0.05);
  }

  tone(freq: number, length = 0.12, volume = 0.18, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + length);
  }

  split(combo: number) {
    this.burst('bandpass', 400, 2600, 0.5, 0.35);
    const base = 520 * 2 ** (Math.min(combo, 8) / 12);
    this.tone(base, 0.12);
    this.tone(base * 1.5, 0.2, 0.18, 0.07);
  }
  whoosh() {
    this.burst('bandpass', 1400, 300, 0.25, 0.25);
  }
  hit() {
    this.burst('lowpass', 1800, 80, 1.2, 0.5);
    this.tone(70, 0.35, 0.5);
  }
  crash() {
    this.burst('lowpass', 3000, 50, 1.6, 0.9);
    this.burst('highpass', 6000, 2500, 0.6, 0.7, 0.05);
    this.tone(48, 0.6, 0.7);
  }
  scrape() {
    this.burst('highpass', 3000, 1500, 0.18, 0.15);
  }
  ignite() {
    this.burst('lowpass', 200, 4000, 0.8, 0.6);
  }
  thunder() {
    this.burst('lowpass', 500, 40, 0.9, 3.5, 0.6);
    this.burst('lowpass', 200, 50, 0.7, 2.5, 1.4);
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.value = this.muted ? 0 : this.volume;
  }
}
