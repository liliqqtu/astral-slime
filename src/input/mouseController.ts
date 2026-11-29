export class MouseKeyboardController {
  private canvas: HTMLCanvasElement;
  private pointerX = 0;
  private pointerY = 0;
  private pointerActive = false;
  private lastPointerMoveMs = 0;
  private lastClickMs = 0;
  private lastDashEmitMs = 0;

  private pendingDash = false;
  private pendingPauseToggle = false;

  private onMouseMove = (e: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerX = e.clientX - rect.left;
    this.pointerY = e.clientY - rect.top;
    this.pointerActive = true;
    this.lastPointerMoveMs = performance.now();
  };

  private emitDash(now: number): void {
    if (now - this.lastDashEmitMs < 150) return;
    this.lastDashEmitMs = now;
    this.pendingDash = true;
  }

  private onMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return;
    const now = performance.now();
    if (now - this.lastClickMs <= 340) {
      this.emitDash(now);
      this.lastClickMs = 0;
    } else {
      this.lastClickMs = now;
    }
  };

  private onDoubleClick = (e: MouseEvent): void => {
    e.preventDefault();
    this.emitDash(performance.now());
    this.lastClickMs = 0;
  };

  private onTouchMove = (e: TouchEvent): void => {
    if (e.touches.length === 0) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointerX = e.touches[0].clientX - rect.left;
    this.pointerY = e.touches[0].clientY - rect.top;
    this.pointerActive = true;
    this.lastPointerMoveMs = performance.now();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      this.pendingPauseToggle = true;
    }
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    window.addEventListener('mousemove', this.onMouseMove);
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    this.canvas.addEventListener('dblclick', this.onDoubleClick);
    this.canvas.addEventListener('touchmove', this.onTouchMove, { passive: true });
    window.addEventListener('keydown', this.onKeyDown);
  }

  public dispose(): void {
    window.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    this.canvas.removeEventListener('touchmove', this.onTouchMove);
    window.removeEventListener('keydown', this.onKeyDown);
  }

  public getPointerState(): {
    x: number;
    y: number;
    active: boolean;
    lastMoveMs: number;
  } {
    return {
      x: this.pointerX,
      y: this.pointerY,
      active: this.pointerActive,
      lastMoveMs: this.lastPointerMoveMs,
    };
  }

  public getSteerAngle(playerScreenX: number, playerScreenY: number): number | null {
    if (!this.pointerActive) return null;
    const dx = this.pointerX - playerScreenX;
    const dy = this.pointerY - playerScreenY;
    if (dx * dx + dy * dy < 14 * 14) {
      return null;
    }
    return Math.atan2(dy, dx);
  }

  public consumeActions(): { dash: boolean; pauseToggle: boolean } {
    const res = {
      dash: this.pendingDash,
      pauseToggle: this.pendingPauseToggle,
    };
    this.pendingDash = false;
    this.pendingPauseToggle = false;
    return res;
  }
}
