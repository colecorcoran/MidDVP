// Phones: tap a side to steer, automatic gas, brake and nitro buttons. Nothing here runs on desktop.

export const isMobile =
  new URLSearchParams(location.search).has('mobile') ||
  (navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);

export const vibrate = (pattern: number | number[]) => {
  if (isMobile) navigator.vibrate?.(pattern);
};

/** A bit over a key press, so lane changes feel immediate under a thumb. */
const STEER = 1.25;

type Zone = 'left' | 'right' | 'brake' | 'nitro';

export class Mobile {
  /** Set by the game: is a race on screen with nothing over it? */
  playing = false;
  private readonly touches = new Map<number, Zone>();
  private readonly root = document.createElement('div');

  constructor(handlers: { pause(): void; radio(step: number): void }) {
    document.body.classList.add('mobile');
    this.root.id = 'touch';
    this.root.innerHTML = `
      <div class="zone left">◀ STEER<small>gas is automatic</small></div><div class="zone right">STEER ▶</div>
      <div class="bar"><button data-m="prev">◀♪</button><button data-m="next">♪▶</button><button data-m="pause">❚❚</button></div>
      <div class="pad brake" data-zone="brake">BRAKE</div><div class="pad nitro" data-zone="nitro">NITRO</div>`;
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
    window.addEventListener('pointermove', (e) => this.move(e));
    const up = (e: PointerEvent) => this.up(e);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', () => this.release());
    // no scrolling, zooming or long-press menus; the menus themselves may still scroll
    const outsideMenus = (e: Event) => !(e.target as Element).closest?.('#menu, #screen, input');
    window.addEventListener('touchmove', (e) => (e.touches.length > 1 || outsideMenus(e)) && e.preventDefault(), { passive: false });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    // fullscreen and orientation lock must come from a tap on a button that leads to driving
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
  }

  private side(e: PointerEvent): Zone {
    return e.clientX < window.innerWidth / 2 ? 'left' : 'right';
  }

  private down(e: PointerEvent) {
    if (!this.playing || (e.target as Element).closest?.('button, input, #menu')) return;
    const pad = (e.target as Element).closest?.<HTMLElement>('[data-zone]')?.dataset.zone as Zone | undefined;
    this.touches.set(e.pointerId, pad ?? this.side(e));
  }

  /** A thumb can slide across the middle to change direction without lifting. */
  private move(e: PointerEvent) {
    const zone = this.touches.get(e.pointerId);
    if (zone === 'left' || zone === 'right') this.touches.set(e.pointerId, this.side(e));
  }

  private up(e: PointerEvent) {
    this.touches.delete(e.pointerId);
  }

  release() {
    this.touches.clear();
  }

  /** Controls for one simulation tick. No smoothing: steering follows the thumb at once. */
  read() {
    const held = new Set(this.touches.values());
    const brake = held.has('brake') ? 1 : 0;
    return {
      throttle: brake ? 0 : 1,
      brake,
      steer: ((held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0)) * STEER,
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
