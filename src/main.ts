import './style.css';
import { SoundEngine } from './game/audio';
import { GameEngine } from './game/engine';
import { GameRenderer } from './game/renderer';
import { SPECIES_TIERS } from './game/species';
import type { ControlMode, GamePhase, InputState } from './game/types';
import { WebcamGestureController } from './input/gestureController';
import { MouseKeyboardController } from './input/mouseController';

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required DOM element #${id}`);
  return el as T;
}

const canvas = getEl<HTMLCanvasElement>('game-canvas');
const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('Unable to acquire 2D rendering context');

// HUD & Overlay elements
const hudEl = getEl<HTMLElement>('hud');
const hudLevelBadge = getEl<HTMLElement>('hud-level-badge');
const hudSpeciesName = getEl<HTMLElement>('hud-species-name');
const hudSourcePill = getEl<HTMLElement>('hud-source-pill');
const hudXpText = getEl<HTMLElement>('hud-xp-text');
const hudXpFill = getEl<HTMLElement>('hud-xp-fill');
const hudStaminaText = getEl<HTMLElement>('hud-stamina-text');
const hudStaminaFill = getEl<HTMLElement>('hud-stamina-fill');
const hudWavePill = getEl<HTMLElement>('hud-wave-pill');
const hudWaveTimer = getEl<HTMLElement>('hud-wave-timer');
const hudThreatBanner = getEl<HTMLElement>('hud-threat-banner');
const hudTime = getEl<HTMLElement>('hud-time');
const hudScore = getEl<HTMLElement>('hud-score');
const hudBest = getEl<HTMLElement>('hud-best');

const controlModeSelect = getEl<HTMLSelectElement>('control-mode-select');
const btnToggleCam = getEl<HTMLButtonElement>('btn-toggle-cam');
const btnToggleSound = getEl<HTMLButtonElement>('btn-toggle-sound');
const btnPause = getEl<HTMLButtonElement>('btn-pause');

const camHudEl = getEl<HTMLElement>('cam-hud');
const camVideo = getEl<HTMLVideoElement>('webcam-video');
const camOverlay = getEl<HTMLCanvasElement>('webcam-overlay');
const camStatus = getEl<HTMLElement>('cam-status');
const btnCalibrate = getEl<HTMLButtonElement>('btn-calibrate');

const menuOverlay = getEl<HTMLElement>('menu-overlay');
const menuCamError = getEl<HTMLElement>('menu-cam-error');
const btnStartCam = getEl<HTMLButtonElement>('btn-start-cam');
const btnStartMouse = getEl<HTMLButtonElement>('btn-start-mouse');

const pauseOverlay = getEl<HTMLElement>('pause-overlay');
const tierLadderEl = getEl<HTMLElement>('tier-ladder');
const btnResume = getEl<HTMLButtonElement>('btn-resume');
const btnRestartPause = getEl<HTMLButtonElement>('btn-restart-pause');
const btnBackMenuPause = getEl<HTMLButtonElement>('btn-back-menu-pause');

const gameoverOverlay = getEl<HTMLElement>('gameover-overlay');
const gameoverKiller = getEl<HTMLElement>('gameover-killer');
const goTime = getEl<HTMLElement>('go-time');
const goScore = getEl<HTMLElement>('go-score');
const goBest = getEl<HTMLElement>('go-best');
const goTier = getEl<HTMLElement>('go-tier');
const goEaten = getEl<HTMLElement>('go-eaten');
const goFood = getEl<HTMLElement>('go-food');
const btnRestart = getEl<HTMLButtonElement>('btn-restart');
const btnBackMenu = getEl<HTMLButtonElement>('btn-back-menu');

// Core subsystems
const sound = new SoundEngine();
const renderer = new GameRenderer();
const mouseCtrl = new MouseKeyboardController(canvas);
const gestureCtrl = new WebcamGestureController(camVideo, camOverlay);

const engine = new GameEngine({
  onEatFood: (kind) => sound.playEatFood(kind),
  onEatCreature: (preyLevel) => sound.playEatCreature(preyLevel),
  onDash: () => sound.playDash(),
  onLevelUp: (newLevel) => sound.playLevelUp(newLevel),
  onFoodWave: () => sound.playFoodWave(),
  onGameOver: () => sound.playGameOver(),
});

let viewWidth = window.innerWidth;
let viewHeight = window.innerHeight;
let controlMode: ControlMode = 'auto';
let lastSyncedPhase: GamePhase | null = null;

function resizeCanvas(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  viewWidth = window.innerWidth;
  viewHeight = window.innerHeight;
  canvas.width = Math.floor(viewWidth * dpr);
  canvas.height = Math.floor(viewHeight * dpr);
  ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
}

resizeCanvas();
window.addEventListener('resize', resizeCanvas);

function renderTierLadder(currentLevel: number): void {
  tierLadderEl.innerHTML = SPECIES_TIERS.map((tier) => {
    const isCurrent = tier.level === currentLevel;
    return `
      <div class="tier-chip ${isCurrent ? 'current' : ''}">
        <span class="tier-dot" style="background:${tier.palette.glow};box-shadow:0 0 8px ${tier.palette.glow};"></span>
        <span>Lv.${tier.level} ${tier.name}</span>
      </div>
    `;
  }).join('');
}

function syncOverlays(phase: GamePhase): void {
  const camActive = gestureCtrl.isActive();
  camHudEl.classList.toggle('hidden', !camActive || phase === 'menu');

  btnToggleCam.textContent = camActive ? '📷 关闭手势' : '📷 开启手势';
  btnToggleCam.classList.toggle('active', camActive);

  if (phase === lastSyncedPhase) return;
  lastSyncedPhase = phase;

  menuOverlay.classList.toggle('hidden', phase !== 'menu');
  hudEl.classList.toggle('hidden', phase === 'menu');
  pauseOverlay.classList.toggle('hidden', phase !== 'paused');
  gameoverOverlay.classList.toggle('hidden', phase !== 'gameover');

  if (phase === 'paused') {
    renderTierLadder(engine.player.level);
  } else if (phase === 'gameover') {
    const snap = engine.getHudSnapshot();
    gameoverKiller.textContent = snap.killerName
      ? `被 Lv.${snap.killerLevel}「${snap.killerName}」吞噬`
      : '星海旅程告一段落';
    goTime.textContent = formatClock(snap.survivalTime);
    goScore.textContent = snap.score.toLocaleString();
    goBest.textContent = snap.bestScore.toLocaleString();
    goTier.textContent = `Lv.${snap.level}${snap.ascension > 0 ? ` ★${snap.ascension}` : ''} ${snap.speciesName}`;
    goEaten.textContent = String(snap.creaturesEaten);
    goFood.textContent = String(snap.foodEaten);
  }
}

function updateHudDisplay(): void {
  const snap = engine.getHudSnapshot();

  hudLevelBadge.textContent =
    snap.ascension > 0 ? `Lv.${snap.level} ★${snap.ascension}` : `Lv.${snap.level}`;
  hudSpeciesName.textContent = snap.speciesName;

  const isCamera = snap.activeControlSource === 'camera';
  hudSourcePill.textContent = isCamera ? '手势控制' : '鼠标控制';
  hudSourcePill.classList.toggle('camera', isCamera);

  const xpRatio = Math.min(100, (snap.xp / Math.max(1, snap.xpToNext)) * 100);
  hudXpText.textContent = `${snap.xp} / ${snap.xpToNext}`;
  hudXpFill.style.width = `${xpRatio.toFixed(1)}%`;

  hudStaminaText.textContent = `${snap.stamina}%`;
  hudStaminaFill.style.width = `${snap.stamina}%`;

  hudWaveTimer.textContent = formatClock(snap.foodWaveCountdown);
  hudWavePill.classList.toggle('imminent', snap.foodWaveCountdown <= 8);
  hudThreatBanner.classList.toggle('hidden', !snap.threatNearby);

  hudTime.textContent = formatClock(snap.survivalTime);
  hudScore.textContent = snap.score.toLocaleString();
  hudBest.textContent = snap.bestScore.toLocaleString();
}

async function enableCameraAndStart(startGame: boolean): Promise<void> {
  sound.unlock();
  menuCamError.classList.add('hidden');
  btnStartCam.disabled = true;
  btnToggleCam.disabled = true;
  const prevLabel = btnStartCam.textContent;
  btnStartCam.textContent = '⏳ 正在启动摄像头与手势模型...';

  try {
    await gestureCtrl.start();
    if (startGame) {
      engine.startNewRun();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '摄像头不可用';
    menuCamError.textContent = `无法启用摄像头（${msg}）。请检查浏览器摄像头权限，或点击右侧「直接使用鼠标游玩」。`;
    menuCamError.classList.remove('hidden');
  } finally {
    btnStartCam.disabled = false;
    btnToggleCam.disabled = false;
    btnStartCam.textContent = prevLabel ?? '📷 开启手势识别开始游戏';
  }
}

// UI event listeners
btnStartCam.addEventListener('click', () => {
  void enableCameraAndStart(true);
});

btnStartMouse.addEventListener('click', () => {
  sound.unlock();
  menuCamError.classList.add('hidden');
  engine.startNewRun();
});

btnToggleCam.addEventListener('click', () => {
  sound.unlock();
  if (gestureCtrl.isActive()) {
    gestureCtrl.stop();
  } else {
    void enableCameraAndStart(false);
  }
});

btnToggleSound.addEventListener('click', () => {
  sound.unlock();
  const next = !sound.isEnabled();
  sound.setEnabled(next);
  btnToggleSound.textContent = next ? '🔊' : '🔇';
});

btnPause.addEventListener('click', () => {
  sound.unlock();
  const paused = engine.togglePause();
  sound.playPause(paused);
});

btnResume.addEventListener('click', () => {
  sound.unlock();
  engine.setPaused(false);
  sound.playPause(false);
});

btnRestartPause.addEventListener('click', () => {
  sound.unlock();
  engine.startNewRun();
});

btnBackMenuPause.addEventListener('click', () => {
  sound.unlock();
  engine.resetWorld('menu');
});

btnRestart.addEventListener('click', () => {
  sound.unlock();
  engine.startNewRun();
});

btnBackMenu.addEventListener('click', () => {
  sound.unlock();
  engine.resetWorld('menu');
});

btnCalibrate.addEventListener('click', () => {
  gestureCtrl.calibrateCenter();
});

controlModeSelect.addEventListener('change', () => {
  controlMode = controlModeSelect.value as ControlMode;
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyC' && !e.repeat) {
    gestureCtrl.calibrateCenter();
  }
  if (e.code === 'Enter' && engine.phase === 'gameover') {
    sound.unlock();
    engine.startNewRun();
  }
});

// Main animation loop
let lastLoopMs = performance.now();

function frame(nowMs: number): void {
  const dt = (nowMs - lastLoopMs) / 1000;
  lastLoopMs = nowMs;

  const gestureSnap = gestureCtrl.update(nowMs);
  if (gestureCtrl.isActive()) {
    camStatus.textContent = gestureSnap.statusText;
  }

  const camActions = gestureCtrl.consumeActions();
  const mouseActions = mouseCtrl.consumeActions();

  const pauseToggleRequested = camActions.pauseToggle || mouseActions.pauseToggle;
  if (
    pauseToggleRequested &&
    (engine.phase === 'playing' || engine.phase === 'paused')
  ) {
    const paused = engine.togglePause();
    sound.playPause(paused);
    if (paused) {
      renderTierLadder(engine.player.level);
    }
  }

  // Player screen coordinates for accurate mouse direction vector
  const playerScreenX =
    viewWidth * 0.5 + (engine.player.x - engine.camera.x) * engine.camera.zoom;
  const playerScreenY =
    viewHeight * 0.5 + (engine.player.y - engine.camera.y) * engine.camera.zoom;

  const mouseAngle = mouseCtrl.getSteerAngle(playerScreenX, playerScreenY);
  const pointerState = mouseCtrl.getPointerState();

  let steerAngle: number | null = null;
  let steerSource: 'camera' | 'mouse' | 'none' = 'none';

  if (controlMode === 'camera') {
    if (gestureSnap.cameraActive && gestureSnap.handDetected && gestureSnap.steerAngle !== null) {
      steerAngle = gestureSnap.steerAngle;
      steerSource = 'camera';
    }
  } else if (controlMode === 'mouse') {
    if (mouseAngle !== null) {
      steerAngle = mouseAngle;
      steerSource = 'mouse';
    }
  } else {
    // Auto hybrid: active hand gesture takes precedence; otherwise seamless mouse
    if (gestureSnap.cameraActive && gestureSnap.handDetected && gestureSnap.steerAngle !== null) {
      steerAngle = gestureSnap.steerAngle;
      steerSource = 'camera';
    } else if (mouseAngle !== null) {
      steerAngle = mouseAngle;
      steerSource = 'mouse';
    }
  }

  const dashRequested =
    (controlMode !== 'mouse' && camActions.dash) ||
    (controlMode !== 'camera' && mouseActions.dash);

  const inputState: InputState = {
    controlMode,
    steerAngle,
    steerSource,
    dashRequested,
    pauseToggleRequested: false,
    pointerScreenX: pointerState.x,
    pointerScreenY: pointerState.y,
    pointerActive: pointerState.active,
  };

  engine.step(dt, inputState);
  renderer.render(ctx!, engine, inputState, viewWidth, viewHeight);
  syncOverlays(engine.phase);

  if (engine.phase === 'playing' || engine.phase === 'paused') {
    updateHudDisplay();
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
