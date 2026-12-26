// Touch: a joystick wherever the left thumb lands, drag to look anywhere on the right half.
// A quick touch that goes nowhere is a tap, on either half.
// Computer: click to take the mouse, then left button grabs, right puts down. WASD or arrows to walk.
import { VIEW } from '../config.ts';

const TAP_MS = 300;
/** How far a finger can slide and still have tapped, in CSS pixels. */
const TAP_SLIP = 12;

export interface Stick {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

export class Controls {
  yaw = 0;
  pitch = -0.35;
  /** The floating joystick, or null when no thumb is down. For drawing. */
  stick: Stick | null = null;
  onStick: (stick: Stick | null) => void = () => {};
  /** A tap or left click, in CSS pixels. With the mouse captured it is always mid-screen. */
  onTap: (x: number, y: number) => void = () => {};
  /** Right click. */
  onPut: () => void = () => {};
  onKey: (code: string) => void = () => {};
  /** Set while the benchmark is driving. */
  locked = false;
  /** Set at the shelf: no walking or looking, but taps still count, and the mouse is a pointer. */
  still = false;
  /** How far the view has been dragged up or down since somebody last set this to zero. */
  tilted = 0;

  private element: HTMLElement;
  private moveId: number | null = null;
  private lookId: number | null = null;
  private lookX = 0;
  private lookY = 0;
  private keys = new Set<string>();
  /** Touches that could still turn out to be taps. */
  private taps = new Map<number, { x: number; y: number; at: number }>();
  /** The browser will not give up the mouse, so it works like a finger instead. */
  private noCapture = false;
  /** It has given up the mouse at least once. */
  private wasCaptured = false;

  constructor(element: HTMLElement) {
    this.element = element;
    element.addEventListener('pointerdown', this.down);
    element.addEventListener('pointermove', this.move);
    element.addEventListener('pointerup', this.up);
    element.addEventListener('pointercancel', this.up);
    element.addEventListener('contextmenu', (e) => e.preventDefault());
    // Safari still pinch-zooms through touch-action: none on some versions.
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === element) this.look(e.movementX, e.movementY, VIEW.lookSpeedMouse);
    });
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLTextAreaElement) return;
      this.keys.add(e.code);
      if (!e.repeat && !this.locked) this.onKey(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.release());
  }

  /** Lets go of everything, for when the page loses the thumbs without being told. */
  release() {
    this.keys.clear();
    this.taps.clear();
    this.moveId = this.lookId = null;
    this.setStick(null);
  }

  private setStick(stick: Stick | null) {
    this.stick = stick;
    this.onStick(stick);
  }

  private look(dx: number, dy: number, speed: number) {
    if (this.locked || this.still) return;
    this.yaw -= dx * speed;
    this.tilted += Math.abs(dy * speed);
    this.pitch = Math.min(1.2, Math.max(-1.45, this.pitch - dy * speed));
  }

  private down = (e: PointerEvent) => {
    const mouse = e.pointerType === 'mouse';
    if (mouse && !this.noCapture && !this.still) {
      if (this.locked) return;
      if (document.pointerLockElement === this.element) {
        if (e.button === 2) this.onPut();
        else if (e.button === 0) this.onTap(this.element.clientWidth / 2, this.element.clientHeight / 2);
      } else void this.capture();
      return;
    }
    if (mouse && e.button === 2) return this.onPut();
    if (this.still) {
      this.taps.set(e.pointerId, { x: e.clientX, y: e.clientY, at: e.timeStamp });
      return;
    }
    this.taps.set(e.pointerId, { x: e.clientX, y: e.clientY, at: e.timeStamp });
    this.element.setPointerCapture(e.pointerId);
    if (!mouse && e.clientX < window.innerWidth / 2 && this.moveId === null) {
      this.moveId = e.pointerId;
      this.setStick({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
    } else if (this.lookId === null) {
      this.lookId = e.pointerId;
      this.lookX = e.clientX;
      this.lookY = e.clientY;
    }
  };

  get captured() {
    return document.pointerLockElement === this.element;
  }

  /** Takes the mouse, so moving it looks around. */
  async capture() {
    try {
      await this.element.requestPointerLock();
      this.wasCaptured = true;
    } catch {
      // Clicking straight back in after Escape is refused as well, and that is only temporary.
      if (!this.wasCaptured) this.noCapture = true;
    }
  }

  private move = (e: PointerEvent) => {
    const tap = this.taps.get(e.pointerId);
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_SLIP) this.taps.delete(e.pointerId);
    if (e.pointerId === this.moveId && this.stick) {
      let dx = e.clientX - this.stick.x;
      let dy = e.clientY - this.stick.y;
      const length = Math.hypot(dx, dy);
      if (length > VIEW.joystickRadius) {
        dx *= VIEW.joystickRadius / length;
        dy *= VIEW.joystickRadius / length;
      }
      this.setStick({ ...this.stick, dx, dy });
    } else if (e.pointerId === this.lookId) {
      this.look(e.clientX - this.lookX, e.clientY - this.lookY, VIEW.lookSpeedTouch);
      this.lookX = e.clientX;
      this.lookY = e.clientY;
    }
  };

  private up = (e: PointerEvent) => {
    const tap = this.taps.get(e.pointerId);
    this.taps.delete(e.pointerId);
    if (tap && e.type === 'pointerup' && e.timeStamp - tap.at < TAP_MS && !this.locked) this.onTap(tap.x, tap.y);
    if (e.pointerId === this.moveId) {
      this.moveId = null;
      this.setStick(null);
    } else if (e.pointerId === this.lookId) this.lookId = null;
  };

  /** Where the player wants to go, in world space, length 0 to 1. */
  wish(): { x: number; z: number } {
    if (this.locked || this.still) return { x: 0, z: 0 };
    const held = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    let right = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
    let ahead = held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown');
    if (this.stick) {
      right += this.stick.dx / VIEW.joystickRadius;
      ahead -= this.stick.dy / VIEW.joystickRadius;
    }
    const length = Math.hypot(right, ahead);
    if (length < 0.08) return { x: 0, z: 0 };
    const scale = 1 / Math.max(1, length);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    return { x: (right * cos - ahead * sin) * scale, z: (-right * sin - ahead * cos) * scale };
  }
}
