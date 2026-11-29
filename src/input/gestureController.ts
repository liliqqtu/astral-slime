import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { GestureSnapshot, HandPosture } from '../game/types';

export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

function dist2D(a: LandmarkPoint, b: LandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Scale-invariant hand posture classifier for MediaPipe 21-point hand landmarks.
 */
export function classifyHandPosture(landmarks: LandmarkPoint[]): HandPosture {
  if (!landmarks || landmarks.length < 21) return 'none';

  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  const palmScale = Math.max(0.025, dist2D(wrist, middleMcp));

  const fingers: Array<{ tip: number; pip: number }> = [
    { tip: 8, pip: 6 },   // index
    { tip: 12, pip: 10 }, // middle
    { tip: 16, pip: 14 }, // ring
    { tip: 20, pip: 18 }, // pinky
  ];

  let extendedCount = 0;
  let curledCount = 0;

  for (const f of fingers) {
    const tipDist = dist2D(landmarks[f.tip], wrist);
    const pipDist = dist2D(landmarks[f.pip], wrist);
    const tipToPalm = dist2D(landmarks[f.tip], middleMcp);

    if (tipDist > pipDist * 1.12 && tipDist > palmScale * 1.3) {
      extendedCount++;
    } else if (tipDist < pipDist * 1.07 || tipToPalm < palmScale * 0.72) {
      curledCount++;
    }
  }

  // Thumb spread check helps distinguish open palm vs relaxed point
  const thumbOut =
    dist2D(landmarks[4], landmarks[17]) > palmScale * 1.02 &&
    dist2D(landmarks[4], landmarks[5]) > palmScale * 0.42;

  if (extendedCount >= 4 || (extendedCount === 3 && thumbOut && curledCount === 0)) {
    return 'open';
  }
  if (extendedCount === 0 && curledCount >= 3) {
    return 'fist';
  }
  return 'point';
}

export interface GestureFrameResult {
  posture: HandPosture;
  steerActive: boolean;
  steerAngle: number | null;
  steerStrength: number;
  pauseHoldProgress: number;
  dashTriggered: boolean;
  pauseTriggered: boolean;
}

const PAUSE_GRACE_SEC = 0.25;
const PAUSE_HOLD_SEC = 1.05; // total ~1.30s open palm triggers pause
const OPEN_TO_FIST_WINDOW_SEC = 1.1;
const DASH_GESTURE_COOLDOWN_SEC = 0.42;
const STEER_DEADZONE = 0.045;

export class GestureStateMachine {
  private anchorX = 0.5;
  private anchorY = 0.5;
  private candidatePosture: HandPosture = 'none';
  private candidateCount = 0;
  private stablePosture: HandPosture = 'none';

  private openDuration = 0;
  private pauseLatched = false;
  private openArmedForDash = false;
  private timeSinceLastOpen = Infinity;
  private dashCooldown = 0;
  private lastSteerAngle: number | null = null;
  private lastSteerStrength = 0;

  public getAnchor(): { x: number; y: number } {
    return { x: this.anchorX, y: this.anchorY };
  }

  public setAnchor(x: number, y: number): void {
    this.anchorX = Math.max(0.2, Math.min(0.8, x));
    this.anchorY = Math.max(0.2, Math.min(0.8, y));
  }

  public resetAnchor(): void {
    this.anchorX = 0.5;
    this.anchorY = 0.5;
  }

  public resetState(): void {
    this.candidatePosture = 'none';
    this.candidateCount = 0;
    this.stablePosture = 'none';
    this.openDuration = 0;
    this.pauseLatched = false;
    this.openArmedForDash = false;
    this.timeSinceLastOpen = Infinity;
    this.dashCooldown = 0;
    this.lastSteerAngle = null;
    this.lastSteerStrength = 0;
  }

  public update(params: {
    rawPosture: HandPosture;
    tipX: number; // mirrored 0..1
    tipY: number; // 0..1
    palmX: number; // mirrored 0..1
    palmY: number; // 0..1
    dt: number;
  }): GestureFrameResult {
    const { rawPosture, tipX, tipY, palmX, palmY, dt } = params;
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);

    // 2-frame debounce for posture transitions
    if (rawPosture === this.candidatePosture) {
      this.candidateCount++;
    } else {
      this.candidatePosture = rawPosture;
      this.candidateCount = 1;
    }

    if (rawPosture === 'none') {
      if (this.candidateCount >= 4) {
        this.stablePosture = 'none';
      }
    } else if (this.candidateCount >= 2 || this.stablePosture === 'none') {
      this.stablePosture = rawPosture;
    }

    let dashTriggered = false;
    let pauseTriggered = false;
    let pauseHoldProgress = 0;

    if (this.stablePosture === 'open') {
      this.openDuration += dt;
      this.timeSinceLastOpen = 0;
      if (!this.pauseLatched) {
        this.openArmedForDash = true;
      }

      if (this.openDuration > PAUSE_GRACE_SEC && !this.pauseLatched) {
        pauseHoldProgress = Math.min(
          1,
          (this.openDuration - PAUSE_GRACE_SEC) / PAUSE_HOLD_SEC
        );
        if (pauseHoldProgress >= 1) {
          pauseTriggered = true;
          this.pauseLatched = true;
          this.openArmedForDash = false;
          pauseHoldProgress = 0;
        }
      }
    } else {
      this.openDuration = 0;
      this.pauseLatched = false;
      this.timeSinceLastOpen += dt;

      if (
        this.stablePosture === 'fist' &&
        this.openArmedForDash &&
        this.timeSinceLastOpen <= OPEN_TO_FIST_WINDOW_SEC &&
        this.dashCooldown <= 0
      ) {
        dashTriggered = true;
        this.openArmedForDash = false;
        this.dashCooldown = DASH_GESTURE_COOLDOWN_SEC;
      }

      if (this.timeSinceLastOpen > OPEN_TO_FIST_WINDOW_SEC) {
        this.openArmedForDash = false;
      }
    }

    // Steering: index finger tip when both raw and stable postures are 'point'
    // so spreading/curling fingers into open/fist never jerks the heading mid-transition.
    let steerActive = false;
    if (this.stablePosture === 'point' && rawPosture === 'point') {
      const dx = tipX - this.anchorX;
      const dy = tipY - this.anchorY;
      const dist = Math.hypot(dx, dy);
      if (dist > STEER_DEADZONE) {
        this.lastSteerAngle = Math.atan2(dy, dx);
        this.lastSteerStrength = Math.min(1, (dist - STEER_DEADZONE) / 0.24);
        steerActive = true;
      }
    } else if (
      this.stablePosture === 'open' &&
      rawPosture === 'open' &&
      this.lastSteerAngle === null
    ) {
      // Allow initial steering from palm center if player starts with open hand
      const dx = palmX - this.anchorX;
      const dy = palmY - this.anchorY;
      const dist = Math.hypot(dx, dy);
      if (dist > STEER_DEADZONE) {
        this.lastSteerAngle = Math.atan2(dy, dx);
        this.lastSteerStrength = Math.min(1, (dist - STEER_DEADZONE) / 0.24);
        steerActive = true;
      }
    }

    return {
      posture: this.stablePosture,
      steerActive: steerActive || (this.stablePosture !== 'none' && this.lastSteerAngle !== null),
      steerAngle: this.stablePosture === 'none' ? null : this.lastSteerAngle,
      steerStrength: this.stablePosture === 'none' ? 0 : this.lastSteerStrength,
      pauseHoldProgress,
      dashTriggered,
      pauseTriggered,
    };
  }
}

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export class WebcamGestureController {
  private video: HTMLVideoElement;
  private overlayCanvas: HTMLCanvasElement;
  private overlayCtx: CanvasRenderingContext2D;
  private landmarker: HandLandmarker | null = null;
  private stream: MediaStream | null = null;
  private stateMachine = new GestureStateMachine();

  private active = false;
  private loading = false;
  private lastTipX = 0.5;
  private lastTipY = 0.5;
  private lastDetectMs = 0;
  private latestLandmarks: LandmarkPoint[] | null = null;

  private pendingDash = false;
  private pendingPauseToggle = false;
  private snapshot: GestureSnapshot = {
    cameraActive: false,
    handDetected: false,
    posture: 'none',
    steerActive: false,
    steerAngle: null,
    steerStrength: 0,
    pauseHoldProgress: 0,
    dashTriggered: false,
    pauseTriggered: false,
    statusText: '摄像头未开启（可用鼠标直接游玩）',
  };

  constructor(video: HTMLVideoElement, overlayCanvas: HTMLCanvasElement) {
    this.video = video;
    this.overlayCanvas = overlayCanvas;
    const ctx = overlayCanvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for gesture preview canvas');
    this.overlayCtx = ctx;
  }

  public isActive(): boolean {
    return this.active;
  }

  public isLoading(): boolean {
    return this.loading;
  }

  public async start(): Promise<void> {
    if (this.active || this.loading) return;
    this.loading = true;
    this.snapshot.statusText = '正在初始化手势模型与摄像头...';

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('当前浏览器不支持摄像头权限接口');
      }

      if (!this.landmarker) {
        const vision = await FilesetResolver.forVisionTasks('./mediapipe/wasm');
        try {
          this.landmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: './mediapipe/hand_landmarker.task',
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.55,
            minHandPresenceConfidence: 0.55,
            minTrackingConfidence: 0.55,
          });
        } catch {
          // Graceful fallback to CPU delegate if WebGL GPU delegate fails
          this.landmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: './mediapipe/hand_landmarker.task',
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.55,
            minHandPresenceConfidence: 0.55,
            minTrackingConfidence: 0.55,
          });
        }
      }

      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320 },
          height: { ideal: 240 },
          facingMode: 'user',
        },
        audio: false,
      });

      this.video.srcObject = this.stream;
      await this.video.play();

      this.stateMachine.resetState();
      this.active = true;
      this.lastDetectMs = 0;
      this.snapshot.cameraActive = true;
      this.snapshot.statusText = '摄像头已开启 · 请伸出食指指向控制方向';
    } catch (err) {
      this.stop();
      const message =
        err instanceof Error ? err.message : '无法访问摄像头或加载手势模型';
      this.snapshot.statusText = `摄像头启动失败: ${message}`;
      throw err;
    } finally {
      this.loading = false;
    }
  }

  public stop(): void {
    this.active = false;
    this.latestLandmarks = null;
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.video.srcObject = null;
    this.stateMachine.resetState();
    this.overlayCtx.clearRect(
      0,
      0,
      this.overlayCanvas.width,
      this.overlayCanvas.height
    );
    this.snapshot = {
      cameraActive: false,
      handDetected: false,
      posture: 'none',
      steerActive: false,
      steerAngle: null,
      steerStrength: 0,
      pauseHoldProgress: 0,
      dashTriggered: false,
      pauseTriggered: false,
      statusText: '摄像头已关闭（鼠标控制可用）',
    };
  }

  public calibrateCenter(): void {
    if (this.latestLandmarks) {
      this.stateMachine.setAnchor(this.lastTipX, this.lastTipY);
    } else {
      this.stateMachine.resetAnchor();
    }
  }

  public update(nowMs: number): GestureSnapshot {
    if (!this.active || !this.landmarker || this.video.readyState < 2) {
      return this.snapshot;
    }

    // Run MediaPipe inference at ~30fps max while drawing smooth preview
    if (nowMs - this.lastDetectMs >= 28 && this.video.currentTime > 0) {
      const detectDt =
        this.lastDetectMs > 0
          ? Math.min(0.16, Math.max(0.016, (nowMs - this.lastDetectMs) / 1000))
          : 0.033;
      this.lastDetectMs = nowMs;
      const result = this.landmarker.detectForVideo(this.video, nowMs);
      const hand = result.landmarks?.[0] ?? null;
      this.latestLandmarks = hand;

      let rawPosture: HandPosture = 'none';
      let tipX = this.lastTipX;
      let tipY = this.lastTipY;
      let palmX = 0.5;
      let palmY = 0.5;

      if (hand && hand.length >= 21) {
        rawPosture = classifyHandPosture(hand);
        // Mirror X so physical right = screen right
        tipX = 1 - hand[8].x;
        tipY = hand[8].y;
        palmX = 1 - hand[9].x;
        palmY = hand[9].y;
        this.lastTipX = tipX;
        this.lastTipY = tipY;
      }

      const frame = this.stateMachine.update({
        rawPosture,
        tipX,
        tipY,
        palmX,
        palmY,
        dt: detectDt,
      });

      if (frame.dashTriggered) this.pendingDash = true;
      if (frame.pauseTriggered) this.pendingPauseToggle = true;

      let statusText = '未检测到手掌 · 请将手置于镜头内';
      if (frame.posture === 'point') {
        statusText = '食指转向中 · 张开手→握拳可加速';
      } else if (frame.posture === 'open') {
        statusText =
          frame.pauseHoldProgress > 0.05
            ? `保持张开以暂停 (${Math.round(frame.pauseHoldProgress * 100)}%)`
            : '手已张开 · 握拳冲刺 / 保持则暂停';
      } else if (frame.posture === 'fist') {
        statusText = '握拳姿态 · 松开食指继续转向';
      }

      this.snapshot = {
        cameraActive: true,
        handDetected: frame.posture !== 'none',
        posture: frame.posture,
        steerActive: frame.steerActive,
        steerAngle: frame.steerAngle,
        steerStrength: frame.steerStrength,
        pauseHoldProgress: frame.pauseHoldProgress,
        dashTriggered: frame.dashTriggered,
        pauseTriggered: frame.pauseTriggered,
        statusText,
      };
    }

    this.drawPreviewOverlay();
    return this.snapshot;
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

  private drawPreviewOverlay(): void {
    const canvas = this.overlayCanvas;
    const ctx = this.overlayCtx;
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);

    // Draw mirrored camera frame
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(this.video, 0, 0, w, h);
    ctx.restore();

    // Subtle dark tint for crisp overlay contrast
    ctx.fillStyle = 'rgba(7, 12, 26, 0.25)';
    ctx.fillRect(0, 0, w, h);

    // Draw anchor virtual joystick crosshair
    const anchor = this.stateMachine.getAnchor();
    const ax = anchor.x * w;
    const ay = anchor.y * h;

    ctx.strokeStyle = 'rgba(125, 249, 255, 0.45)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(ax, ay, 14, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(ax, ay, 36, 0, Math.PI * 2);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(125, 249, 255, 0.22)';
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw pause hold arc around anchor when holding open palm
    if (this.snapshot.pauseHoldProgress > 0.01) {
      ctx.beginPath();
      ctx.arc(
        ax,
        ay,
        24,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * this.snapshot.pauseHoldProgress
      );
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }

    if (!this.latestLandmarks) return;

    // Draw skeleton
    ctx.strokeStyle = 'rgba(102, 232, 255, 0.72)';
    ctx.lineWidth = 1.6;
    for (const [i, j] of HAND_CONNECTIONS) {
      const p1 = this.latestLandmarks[i];
      const p2 = this.latestLandmarks[j];
      ctx.beginPath();
      ctx.moveTo((1 - p1.x) * w, p1.y * h);
      ctx.lineTo((1 - p2.x) * w, p2.y * h);
      ctx.stroke();
    }

    // Draw steering line from anchor to mirrored index tip
    const tip = this.latestLandmarks[8];
    const tx = (1 - tip.x) * w;
    const ty = tip.y * h;

    if (this.snapshot.steerAngle !== null) {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(tx, ty);
      ctx.strokeStyle =
        this.snapshot.posture === 'fist'
          ? '#ff7eb6'
          : this.snapshot.posture === 'open'
          ? '#ffd166'
          : '#5ffbf1';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // Index fingertip highlight
    ctx.beginPath();
    ctx.arc(tx, ty, 5.5, 0, Math.PI * 2);
    ctx.fillStyle =
      this.snapshot.posture === 'fist'
        ? '#ff7eb6'
        : this.snapshot.posture === 'open'
        ? '#ffd166'
        : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#38f2d8';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
