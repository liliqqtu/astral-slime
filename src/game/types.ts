export type ControlMode = 'auto' | 'camera' | 'mouse';

export type GamePhase = 'menu' | 'playing' | 'paused' | 'gameover';

export type CoreShape =
  | 'triangle'
  | 'diamond'
  | 'pentagon'
  | 'star'
  | 'hexagon'
  | 'octagon'
  | 'mandala';

export interface SpeciesPalette {
  bodyInner: string;
  bodyOuter: string;
  rim: string;
  core: string;
  glow: string;
}

export interface SpeciesTier {
  level: number;
  name: string;
  englishName: string;
  coreShape: CoreShape;
  baseRadius: number;
  baseSpeed: number;
  turnRate: number;
  xpToNext: number;
  xpReward: number;
  scoreReward: number;
  cameraZoom: number;
  palette: SpeciesPalette;
}

export interface Vec2 {
  x: number;
  y: number;
}

export type FoodKind = 'mote' | 'bloom' | 'nectar';

export interface FoodItem {
  id: number;
  kind: FoodKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  driftPhase: number;
  driftFreq: number;
  radius: number;
  xp: number;
  score: number;
  stamina: number;
  rotation: number;
  spin: number;
  color: string;
  shape: 'triangle' | 'diamond' | 'hexagon' | 'star';
  age: number;
  edibleDelay: number; // brief scatter grace so killed slime drops aren't insta-vacuumed
}

export interface Creature {
  id: number;
  isPlayer: boolean;
  name: string;
  level: number;
  ascension: number;
  xp: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  targetAngle: number;
  radius: number;
  targetRadius: number;
  dashTimer: number;
  dashCooldown: number;
  stamina: number; // 0..100
  wobblePhase: number;
  squash: number; // 0..1 visual stretch during dash/eat
  eatFlash: number; // 0..1 glow pulse on eating
  levelUpFlash: number; // 0..1 ring wave on level up
  spawnProtection: number; // brief grace timer for newly spawned player
  blinkTimer: number;
  aiThinkTimer: number;
  aiWanderAngle: number;
  aiGoalX: number;
  aiGoalY: number;
  trail: Vec2[];
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  shape: 'circle' | 'diamond' | 'ring';
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface SanctuaryRing {
  x: number;
  y: number;
  radius: number;
  color: string;
  phase: number;
  spin: number;
}

export interface WavePulse {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  alpha: number;
}

export type HandPosture = 'none' | 'point' | 'open' | 'fist';

export interface GestureSnapshot {
  cameraActive: boolean;
  handDetected: boolean;
  posture: HandPosture;
  steerActive: boolean;
  steerAngle: number | null;
  steerStrength: number; // 0..1
  pauseHoldProgress: number; // 0..1 while hand stays open
  dashTriggered: boolean;
  pauseTriggered: boolean;
  statusText: string;
}

export interface InputState {
  controlMode: ControlMode;
  steerAngle: number | null;
  steerSource: 'camera' | 'mouse' | 'none';
  dashRequested: boolean;
  pauseToggleRequested: boolean;
  pointerScreenX: number;
  pointerScreenY: number;
  pointerActive: boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  score: number;
  bestScore: number;
  survivalTime: number;
  bestTime: number;
  level: number;
  ascension: number;
  speciesName: string;
  xp: number;
  xpToNext: number;
  stamina: number;
  dashReady: boolean;
  foodWaveCountdown: number;
  foodWaveNumber: number;
  creaturesEaten: number;
  foodEaten: number;
  foodCount: number;
  creatureCount: number;
  activeControlSource: 'camera' | 'mouse' | 'none';
  cameraZoom: number;
  killerName: string | null;
  killerLevel: number | null;
  threatNearby: boolean;
}
