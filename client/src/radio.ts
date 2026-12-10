// The car radio: a synthesised station, your own MP3s (kept only in this browser), or silence.

const STATIONS = ['MID FM', 'USB', 'Radio Off'] as const;

/** Original loops, described as numbers: tempo and four chords (semitones from A). */
const SONGS = [
  { title: 'Gardiner Lights', bpm: 92, chords: [[0, 3, 7, 10], [-4, 0, 3, 7], [3, 7, 10, 14], [-2, 2, 5, 9]] },
  { title: 'Rain on the 401', bpm: 78, chords: [[5, 8, 12, 15], [0, 3, 7, 10], [-4, 0, 3, 7], [-5, -2, 2, 5]] },
  { title: 'Viaduct at 1 AM', bpm: 104, chords: [[-2, 1, 5, 8], [3, 6, 10, 13], [-4, 0, 3, 7], [-7, -3, 0, 4]] },
];
const hz = (semitone: number) => 220 * 2 ** (semitone / 12);

interface Track {
  name: string;
  blob: Blob;
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('middvp-usb', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('tracks', { keyPath: 'name' });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

export class Radio {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private synth!: GainNode;
  private noise!: AudioBuffer;
  private readonly player = new Audio();
  private tracks: Track[] = [];
  private order: number[] = [];
  private at = 0;
  private url = '';
  private station = 0;
  private volume = 0.6;
  private song = 0;
  private beat = 0;
  private nextBeat = 0;
  private duck = 1;
  private readonly overlay = document.createElement('div');
  private hideTimer = 0;
  onChange = () => {};

  constructor() {
    this.overlay.id = 'radio';
    this.overlay.className = 'hidden';
    document.body.appendChild(this.overlay);
    this.player.onended = () => this.skip();
    void this.load();
    // drag MP3s anywhere onto the page
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      if (e.dataTransfer?.files.length) void this.add(e.dataTransfer.files);
    });
  }

  get status() {
    return `${STATIONS[this.station]} — ${this.title()}`;
  }
  get trackCount() {
    return this.tracks.length;
  }

  /** Call from a key press or click; browsers block sound before that. */
  start(ctx: AudioContext | null) {
    if (this.ctx || !ctx) return;
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.volume;
    this.out.connect(ctx.destination);
    this.synth = ctx.createGain();
    this.synth.connect(this.out);
    ctx.createMediaElementSource(this.player).connect(this.out);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.nextBeat = ctx.currentTime;
    setInterval(() => this.schedule(), 40);
    this.tune();
  }

  private async load() {
    try {
      const db = await database();
      const request = db.transaction('tracks').objectStore('tracks').getAll();
      request.onsuccess = () => {
        this.tracks = request.result as Track[];
        this.shuffle();
        this.onChange();
      };
    } catch {
      // no storage available: tracks last for this visit only
    }
  }

  async add(files: FileList) {
    const added = [...files].filter((f) => f.type.startsWith('audio/') || /\.(mp3|m4a|ogg|wav)$/i.test(f.name));
    if (!added.length) return;
    for (const file of added) {
      const track = { name: file.name, blob: file };
      this.tracks = [...this.tracks.filter((t) => t.name !== file.name), track];
      try {
        const db = await database();
        db.transaction('tracks', 'readwrite').objectStore('tracks').put(track);
      } catch {
        // keep it in memory only
      }
    }
    this.shuffle();
    this.station = 1;
    this.tune();
  }

  private shuffle() {
    this.order = this.tracks.map((_, i) => i);
    for (let i = this.order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.order[i], this.order[j]] = [this.order[j], this.order[i]];
    }
    this.at = 0;
  }

  private title() {
    if (this.station === 0) return SONGS[this.song].title;
    if (this.station === 1) return this.tracks[this.order[this.at]]?.name.replace(/\.\w+$/, '') ?? 'Drop MP3s onto the page';
    return 'Just the rain';
  }

  change(step: number) {
    this.station = (this.station + step + STATIONS.length) % STATIONS.length;
    this.crackle();
    this.tune();
  }

  skip() {
    if (this.station === 0) this.song = (this.song + 1) % SONGS.length;
    else if (this.station === 1 && this.tracks.length) this.at = (this.at + 1) % this.order.length;
    this.tune();
  }

  adjust(step: number) {
    this.volume = Math.min(1, Math.max(0, this.volume + step));
    this.show(`Volume ${Math.round(this.volume * 100)}%`);
  }

  private tune() {
    this.player.pause();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = '';
    const track = this.station === 1 ? this.tracks[this.order[this.at]] : undefined;
    if (track && this.ctx) {
      this.url = URL.createObjectURL(track.blob);
      this.player.src = this.url;
      void this.player.play().catch(() => {});
    }
    this.show(this.title());
    this.onChange();
  }

  private show(title: string) {
    this.overlay.innerHTML = '';
    for (const [tag, text] of [['b', STATIONS[this.station]], ['span', title]]) {
      const el = document.createElement(tag);
      el.textContent = text;
      this.overlay.appendChild(el);
    }
    this.overlay.classList.remove('hidden');
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => this.overlay.classList.add('hidden'), 3000);
  }

  /** Dip for a moment so a big effect stands out. */
  punch() {
    this.duck = 0.35;
  }

  /** Quieter under nitro, quieter still during a crash. */
  update(dt: number, boost: number, crashing: boolean, muted: boolean) {
    if (!this.ctx) return;
    const target = crashing ? 0.2 : 1 - boost * 0.4;
    this.duck += (target - this.duck) * Math.min(1, dt * 4);
    this.out.gain.value = muted ? 0 : this.volume * this.duck;
  }

  private crackle() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2500;
    const gain = this.ctx.createGain();
    for (let i = 0; i < 12; i++) gain.gain.setValueAtTime(Math.random() * 0.5, t + i * 0.02);
    gain.gain.setValueAtTime(0, t + 0.25);
    src.connect(filter).connect(gain).connect(this.out);
    src.start(t);
    src.stop(t + 0.26);
  }

  private note(freq: number, t: number, length: number, volume: number, type: OscillatorType, cutoff: number, endFreq = freq) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + length);
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(filter).connect(gain).connect(this.synth);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  private hiss(t: number, length: number, volume: number, freq: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(filter).connect(gain).connect(this.synth);
    src.start(t);
    src.stop(t + length);
  }

  /** Queue eighth notes a little ahead of time. */
  private schedule() {
    const ctx = this.ctx!;
    const song = SONGS[this.song];
    const eighth = 30 / song.bpm;
    if (this.nextBeat < ctx.currentTime) this.nextBeat = ctx.currentTime + 0.05;
    while (this.nextBeat < ctx.currentTime + 0.2) {
      const t = this.nextBeat;
      const i = this.beat % 8;
      const chord = song.chords[Math.floor(this.beat / 8) % song.chords.length];
      if (this.station === 0) {
        if (i === 0 || i === 4) this.note(140, t, 0.22, 0.5, 'sine', 2000, 42);
        if (i === 2 || i === 6) this.hiss(t, 0.16, 0.16, 1500);
        this.hiss(t, 0.04, i % 2 ? 0.06 : 0.03, 7000);
        this.note(hz(chord[0] - 24), t, eighth * 0.9, 0.2, 'sawtooth', 420);
        if (i === 0) for (const n of chord) this.note(hz(n), t, eighth * 7.5, 0.035, 'sawtooth', 1100);
        this.note(hz(chord[(i * 3) % 4] + 12), t, eighth * 1.4, 0.04, 'square', 2200);
      }
      this.beat++;
      this.nextBeat += eighth;
    }
  }
}
