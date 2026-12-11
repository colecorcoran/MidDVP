// Phones: tilt steering, touch pedals, and the little on-screen buttons. Nothing here runs on desktop.

export const isMobile =
  new URLSearchParams(location.search).has('mobile') ||
  (navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);

export const vibrate = (pattern: number | number[]) => {
  if (isMobile) navigator.vibrate?.(pattern);
};

const DEAD = 3; // degrees of wobble that do nothing
const FULL = 28; // degrees for full lock at normal sensitivity
const TAP = 300; // ms: double-tap window

type Zone = 'gas' | 'brake' | 'nitro' | 'left' | 'right';
type Permission = { requestPermission?: () => Promise<'granted' | 'denied'> };

export class Mobile {
  /** Set by the game: is a race on screen with nothing over it? */
  playing = false;
  sensitivity = 1;
  private readonly touches = new Map<number, { zone: Zone; at: number }>();
  private lastTap = -1e9;
  private roll: number | null = null;
  private neutral: number | null = null;
  private steer = 0;
  private asked = false;
  private arrows = false;
  private readonly root = document.createElement('div');

  constructor(handlers: { pause(): void; radio(step: number): void }) {
    document.body.classList.add('mobile');
    this.root.id = 'touch';
    this.root.innerHTML = `
      <div class="zone gas">GAS<small>double-tap and hold for nitro</small></div><div class="zone brake">BRAKE</div>
      <div class="bar"><button data-m="prev">◀♪</button><button data-m="next">♪▶</button><button data-m="pause">❚❚</button></div>
      <div class="arrow left" data-arrow="left">◀</div><div class="arrow right" data-arrow="right">▶</div>
      <div class="note"></div>`;
    const rotate = document.createElement('div');
    rotate.id = 'rotate';
    rotate.innerHTML = '<div class="phone"></div><p>Rotate your phone</p>';
    document.body.append(this.root, rotate);
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-m]')) {
      button.onclick = () => {
        const act = button.dataset.m;
        if (act === 'pause') handlers.pause();
        else handlers.radio(act === 'next' ? 1 : -1);
        button.blur();
      };
    }

    window.addEventListener('pointerdown', (e) => this.down(e));
    const up = (e: PointerEvent) => this.up(e);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', () => this.release());
    // no scrolling, zooming or long-press menus; the menus themselves may still scroll
    const outsideMenus = (e: Event) => !(e.target as Element).closest?.('#menu, #screen, input');
    window.addEventListener('touchmove', (e) => (e.touches.length > 1 || outsideMenus(e)) && e.preventDefault(), { passive: false });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    window.addEventListener('deviceorientation', (e) => this.orient(e));
    window.addEventListener('orientationchange', () => {
      this.neutral = null;
      setTimeout(() => window.dispatchEvent(new Event('resize')), 300);
    });
    // permission, fullscreen and orientation lock must come from a tap on a button that leads to driving
    document.addEventListener(
      'click',
      (e) => {
        const act = (e.target as Element).closest?.('button')?.dataset.act;
        if (act && ['solo', 'create', 'go', 'ready', 'start', 'resume', 'restart'].includes(act)) this.arm();
      },
      true,
    );
  }

  private arm() {
    const full = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    const lock = () => void (screen.orientation as { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => {});
    if (full) void full.then(lock, () => {});
    else lock();
    if (this.asked) return;
    this.asked = true;
    const api = (window.DeviceOrientationEvent as unknown as Permission | undefined) ?? null;
    if (!api) return this.useArrows('Tilt is not available. Use the arrows to steer.');
    const watch = () =>
      setTimeout(() => this.roll === null && this.useArrows('No tilt sensor found. Use the arrows to steer.'), 1500);
    if (!api.requestPermission) return void watch();
    api.requestPermission().then(
      (answer) => (answer === 'granted' ? watch() : this.useArrows('Tilt was not allowed. Use the arrows to steer.')),
      () => this.useArrows('Tilt is not available. Use the arrows to steer.'),
    );
  }

  private useArrows(message: string) {
    this.arrows = true;
    this.root.classList.add('arrows');
    const note = this.root.querySelector('.note')!;
    note.textContent = message;
    setTimeout(() => (note.textContent = ''), 6000);
  }

  /** How far the right edge of the screen dips below level, in degrees. Works in either landscape. */
  private orient(e: DeviceOrientationEvent) {
    if (e.beta === null || e.gamma === null) return;
    const b = (e.beta * Math.PI) / 180;
    const g = (e.gamma * Math.PI) / 180;
    const x = Math.cos(b) * Math.sin(g); // gravity in the phone's own axes
    const y = -Math.sin(b);
    const angle = ((Number((window as { orientation?: number }).orientation ?? screen.orientation?.angle ?? 0) % 360) + 360) % 360;
    const across = angle === 90 ? -y : angle === 270 ? y : angle === 180 ? -x : x;
    this.roll = (Math.asin(Math.max(-1, Math.min(1, across))) * 180) / Math.PI;
    if (this.arrows) {
      this.arrows = false; // the sensor turned up after all
      this.root.classList.remove('arrows');
    }
  }

  /** Whatever angle the phone is at now becomes "straight". */
  calibrate() {
    this.neutral = this.roll;
    this.steer = 0;
  }

  private down(e: PointerEvent) {
    if (!this.playing || (e.target as Element).closest?.('button, input, #menu')) return;
    const arrow = (e.target as Element).closest?.<HTMLElement>('[data-arrow]')?.dataset.arrow as Zone | undefined;
    const top = e.clientY < window.innerHeight / 2;
    const now = e.timeStamp; // when the finger moved, even if the frame was late
    let zone: Zone = arrow ?? (top ? 'gas' : 'brake');
    if (zone === 'gas' && now - this.lastTap <= TAP) zone = 'nitro';
    this.touches.set(e.pointerId, { zone, at: now });
  }

  private up(e: PointerEvent) {
    const touch = this.touches.get(e.pointerId);
    const now = e.timeStamp; // when the finger moved, even if the frame was late
    // only a quick tap counts as the first half of a double-tap
    if (touch?.zone === 'gas' && now - touch.at < TAP) this.lastTap = now;
    this.touches.delete(e.pointerId);
  }

  release() {
    this.touches.clear();
  }

  /** Controls for one simulation tick. */
  read() {
    const held = new Set([...this.touches.values()].map((t) => t.zone));
    let target = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
    if (!this.arrows && this.roll !== null) {
      this.neutral ??= this.roll;
      const tilt = this.roll - this.neutral;
      const amount = Math.max(0, Math.abs(tilt) - DEAD) / (FULL / this.sensitivity - DEAD);
      target = Math.sign(tilt) * Math.min(1, amount);
    }
    this.steer += (target - this.steer) * 0.2; // takes the jitter out
    return {
      throttle: held.has('gas') || held.has('nitro') ? 1 : 0,
      brake: held.has('brake') ? 1 : 0,
      steer: Math.abs(this.steer) < 0.01 ? 0 : this.steer,
      nitro: held.has('nitro'),
    };
  }

  /** Show or hide the race controls. */
  show(playing: boolean) {
    if (playing === this.playing) return;
    this.playing = playing;
    this.release();
    this.root.classList.toggle('on', playing);
  }

  /** Flash the GAS / BRAKE hints at the start of a race. */
  hints() {
    this.root.classList.remove('hint');
    void this.root.offsetWidth;
    this.root.classList.add('hint');
  }
}
