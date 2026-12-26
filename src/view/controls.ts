// Touch: a joystick wherever the left thumb lands, drag to look anywhere on the right half.
// Computer: click to grab the mouse, WASD or arrows to walk.
import { VIEW } from '../config.ts';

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
  /** Set while the benchmark is driving. */
  locked = false;

  private element: HTMLElement;
  private moveId: number | null = null;
  private lookId: number | null = null;
  private lookX = 0;
  private lookY = 0;
  private keys = new Set<string>();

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
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.release());
  }

  /** Lets go of everything, for when the page loses the thumbs without being told. */
  release() {
    this.keys.clear();
    this.moveId = this.lookId = null;
    this.setStick(null);
  }

  private setStick(stick: Stick | null) {
    this.stick = stick;
    this.onStick(stick);
  }

  private look(dx: number, dy: number, speed: number) {
    if (this.locked) return;
    this.yaw -= dx * speed;
    this.pitch = Math.min(1.2, Math.max(-1.45, this.pitch - dy * speed));
  }

  private down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') {
      if (!this.locked && document.pointerLockElement !== this.element) {
        // Rejects if Escape was pressed a moment ago. Clicking again works.
        void Promise.resolve(this.element.requestPointerLock()).catch(() => {});
      }
      return;
    }
    this.element.setPointerCapture(e.pointerId);
    if (e.clientX < window.innerWidth / 2 && this.moveId === null) {
      this.moveId = e.pointerId;
      this.setStick({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
    } else if (this.lookId === null) {
      this.lookId = e.pointerId;
      this.lookX = e.clientX;
      this.lookY = e.clientY;
    }
  };

  private move = (e: PointerEvent) => {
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
    if (e.pointerId === this.moveId) {
      this.moveId = null;
      this.setStick(null);
    } else if (e.pointerId === this.lookId) this.lookId = null;
  };

  /** Where the player wants to go, in world space, length 0 to 1. */
  wish(): { x: number; z: number } {
    if (this.locked) return { x: 0, z: 0 };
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
