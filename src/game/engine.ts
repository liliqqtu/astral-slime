import { AI_NAMES, MAX_SPECIES_LEVEL, getSpeciesTier } from './species';
import type {
  Creature,
  FloatingText,
  FoodItem,
  FoodKind,
  GamePhase,
  HudSnapshot,
  InputState,
  Particle,
  SanctuaryRing,
  WavePulse,
} from './types';

export const WORLD_RADIUS = 2300;
export const FOOD_WAVE_INTERVAL = 60; // seconds per major food refresh
export const INITIAL_FOOD_COUNT = 360;
export const WAVE_FOOD_COUNT = 180;
export const MAX_FOOD_COUNT = 540;
export const MIN_AMBIENT_FOOD = 180;
export const TARGET_CREATURE_COUNT = 56;

export const DASH_DURATION = 0.38;
export const DASH_COOLDOWN = 0.45;
export const DASH_STAMINA_COST = 34;
export const DASH_SPEED_MULT = 2.25;
export const PLAYER_BASE_SPEED_MULT = 1.12;
export const AI_DASH_DURATION = 0.22;
export const AI_DASH_COOLDOWN = 2.1;
export const AI_DASH_SPEED_MULT = 1.55;
export const STAMINA_REGEN_PER_SEC = 16;

const STORAGE_BEST_SCORE_KEY = 'astral_slime_best_score_v1';
const STORAGE_BEST_TIME_KEY = 'astral_slime_best_time_v1';

export interface EngineCallbacks {
  onEatFood?: (kind: FoodKind) => void;
  onEatCreature?: (preyLevel: number) => void;
  onDash?: () => void;
  onLevelUp?: (newLevel: number) => void;
  onFoodWave?: () => void;
  onGameOver?: () => void;
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  shake: number;
}

function normalizeAngle(a: number): number {
  let angle = a % (Math.PI * 2);
  if (angle > Math.PI) angle -= Math.PI * 2;
  if (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rotateToward(current: number, target: number, maxStep: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxStep) return normalizeAngle(target);
  return normalizeAngle(current + Math.sign(diff) * maxStep);
}

function randomInCircle(maxRadius: number): { x: number; y: number } {
  const r = Math.sqrt(Math.random()) * maxRadius;
  const theta = Math.random() * Math.PI * 2;
  return { x: Math.cos(theta) * r, y: Math.sin(theta) * r };
}

function readStorageNumber(key: string): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(key);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

function writeStorageNumber(key: string, value: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, String(Math.floor(value)));
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export class GameEngine {
  public phase: GamePhase = 'menu';
  public player!: Creature;
  public creatures: Creature[] = [];
  public foods: FoodItem[] = [];
  public particles: Particle[] = [];
  public floatingTexts: FloatingText[] = [];
  public wavePulses: WavePulse[] = [];
  public sanctuaryRings: SanctuaryRing[] = [];
  public camera: CameraState = { x: 0, y: 0, zoom: 1.24, shake: 0 };

  public score = 0;
  public bestScore = 0;
  public survivalTime = 0;
  public bestTime = 0;
  public foodWaveTimer = FOOD_WAVE_INTERVAL;
  public foodWaveNumber = 1;
  public creaturesEaten = 0;
  public foodEaten = 0;
  public killerName: string | null = null;
  public killerLevel: number | null = null;
  public activeControlSource: 'camera' | 'mouse' | 'none' = 'none';
  public threatNearby = false;

  private nextId = 1;
  private ambientFoodTimer = 0;
  private spawnCheckTimer = 0;
  private worldTime = 0;
  private callbacks: EngineCallbacks;

  constructor(callbacks: EngineCallbacks = {}) {
    this.callbacks = callbacks;
    this.bestScore = readStorageNumber(STORAGE_BEST_SCORE_KEY);
    this.bestTime = readStorageNumber(STORAGE_BEST_TIME_KEY);
    this.initSanctuaryRings();
    this.resetWorld('menu');
  }

  private initSanctuaryRings(): void {
    this.sanctuaryRings = [
      { x: 0, y: 0, radius: 280, color: '#38f2d8', phase: 0, spin: 0.14 },
      { x: -980, y: -620, radius: 230, color: '#61a8ff', phase: 1.4, spin: -0.18 },
      { x: 1020, y: -560, radius: 220, color: '#ff70c8', phase: 2.3, spin: 0.16 },
      { x: -820, y: 920, radius: 240, color: '#ffd166', phase: 3.7, spin: -0.15 },
      { x: 900, y: 880, radius: 250, color: '#a87dff', phase: 5.1, spin: 0.17 },
    ];
  }

  public resetWorld(initialPhase: GamePhase = 'playing'): void {
    this.phase = initialPhase;
    this.creatures = [];
    this.foods = [];
    this.particles = [];
    this.floatingTexts = [];
    this.wavePulses = [];
    this.score = 0;
    this.survivalTime = 0;
    this.foodWaveTimer = FOOD_WAVE_INTERVAL;
    this.foodWaveNumber = 1;
    this.creaturesEaten = 0;
    this.foodEaten = 0;
    this.killerName = null;
    this.killerLevel = null;
    this.threatNearby = false;
    this.ambientFoodTimer = 0;
    this.spawnCheckTimer = 0;

    this.player = this.createCreature({
      isPlayer: true,
      name: '星渊玩家',
      level: 1,
      x: 0,
      y: 0,
      angle: -Math.PI / 2,
    });
    this.player.spawnProtection = 2.4;
    this.creatures.push(this.player);

    this.camera = {
      x: this.player.x,
      y: this.player.y,
      zoom: getSpeciesTier(1).cameraZoom,
      shake: 0,
    };

    // Guarantee welcoming food near starting area so early swimming feels active
    const nearStarterCount = 22;
    for (let i = 0; i < nearStarterCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = 110 + Math.random() * 430;
      this.spawnFood(i < 3 ? 'bloom' : 'mote', {
        x: Math.cos(a) * dist,
        y: Math.sin(a) * dist,
      });
    }
    for (let i = nearStarterCount; i < INITIAL_FOOD_COUNT; i++) {
      this.spawnFood(this.pickInitialFoodKind());
    }

    for (let i = 0; i < TARGET_CREATURE_COUNT; i++) {
      this.spawnEcosystemCreature(true);
    }
  }

  public startNewRun(): void {
    this.resetWorld('playing');
  }

  public setPaused(paused: boolean): void {
    if (this.phase === 'playing' && paused) {
      this.phase = 'paused';
    } else if (this.phase === 'paused' && !paused) {
      this.phase = 'playing';
    }
  }

  public togglePause(): boolean {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      return true;
    }
    if (this.phase === 'paused') {
      this.phase = 'playing';
      return false;
    }
    return false;
  }

  private pickInitialFoodKind(): FoodKind {
    const r = Math.random();
    if (r < 0.08) return 'nectar';
    if (r < 0.3) return 'bloom';
    return 'mote';
  }

  private createCreature(opts: {
    isPlayer: boolean;
    name: string;
    level: number;
    x: number;
    y: number;
    angle: number;
  }): Creature {
    const tier = getSpeciesTier(opts.level);
    return {
      id: this.nextId++,
      isPlayer: opts.isPlayer,
      name: opts.name,
      level: opts.level,
      ascension: 0,
      xp: 0,
      x: opts.x,
      y: opts.y,
      vx: Math.cos(opts.angle) * tier.baseSpeed,
      vy: Math.sin(opts.angle) * tier.baseSpeed,
      angle: opts.angle,
      targetAngle: opts.angle,
      radius: tier.baseRadius,
      targetRadius: tier.baseRadius,
      dashTimer: 0,
      dashCooldown: 0,
      stamina: 100,
      wobblePhase: Math.random() * Math.PI * 2,
      squash: 0,
      eatFlash: 0,
      levelUpFlash: 0,
      spawnProtection: opts.isPlayer ? 2.4 : 0.8,
      blinkTimer: 1.5 + Math.random() * 3,
      aiThinkTimer: Math.random() * 0.2,
      aiWanderAngle: opts.angle,
      aiGoalX: opts.x,
      aiGoalY: opts.y,
      trail: [],
    };
  }

  private pickEcosystemSpawnLevel(): number {
    const playerLv = this.player ? this.player.level : 1;
    const roll = Math.random();
    // Weighted ecological pyramid: plenty of lower tiers, balanced mid/apex rivals
    if (playerLv <= 2) {
      if (roll < 0.34) return 1;
      if (roll < 0.62) return 2;
      if (roll < 0.8) return 3;
      if (roll < 0.91) return 4;
      if (roll < 0.97) return 5;
      return 6;
    }
    if (playerLv <= 4) {
      if (roll < 0.26) return 1;
      if (roll < 0.48) return 2;
      if (roll < 0.68) return 3;
      if (roll < 0.83) return 4;
      if (roll < 0.93) return 5;
      if (roll < 0.98) return 6;
      return 7;
    }
    // Endless high-level tension: keep food chain alive + spawn worthy predators/rivals
    if (roll < 0.2) return 1;
    if (roll < 0.38) return 2;
    if (roll < 0.54) return 3;
    if (roll < 0.69) return 4;
    if (roll < 0.83) return 5;
    if (roll < 0.93) return 6;
    return 7;
  }

  private spawnEcosystemCreature(initialSpread = false): void {
    const level = this.pickEcosystemSpawnLevel();
    const minDistFromPlayer = initialSpread ? 460 : 620;
    let pos = randomInCircle(WORLD_RADIUS - 140);
    for (let attempt = 0; attempt < 12; attempt++) {
      const candidate = randomInCircle(WORLD_RADIUS - 140);
      const dx = candidate.x - this.player.x;
      const dy = candidate.y - this.player.y;
      if (dx * dx + dy * dy >= minDistFromPlayer * minDistFromPlayer) {
        pos = candidate;
        break;
      }
    }

    const name = AI_NAMES[Math.floor(Math.random() * AI_NAMES.length)];
    const creature = this.createCreature({
      isPlayer: false,
      name,
      level,
      x: pos.x,
      y: pos.y,
      angle: Math.random() * Math.PI * 2 - Math.PI,
    });
    this.creatures.push(creature);
  }

  private createFoodItem(
    kind: FoodKind,
    pos: { x: number; y: number },
    opts?: {
      vx?: number;
      vy?: number;
      color?: string;
      edibleDelay?: number;
    }
  ): FoodItem {
    const angle = Math.random() * Math.PI * 2;
    const baseDrift = kind === 'nectar' ? 28 : kind === 'bloom' ? 22 : 18;
    const paletteMotes = ['#5ffbf1', '#86f7b5', '#7dd3fc', '#fde68a', '#f9a8d4', '#c4b5fd'];
    const shapes: FoodItem['shape'][] = ['triangle', 'diamond', 'hexagon'];

    return {
      id: this.nextId++,
      kind,
      x: pos.x,
      y: pos.y,
      vx: opts?.vx ?? Math.cos(angle) * (baseDrift + Math.random() * 14),
      vy: opts?.vy ?? Math.sin(angle) * (baseDrift + Math.random() * 14),
      driftPhase: Math.random() * Math.PI * 2,
      driftFreq: 0.7 + Math.random() * 1.1,
      radius: kind === 'nectar' ? 16 : kind === 'bloom' ? 10 : 6.5,
      xp: kind === 'nectar' ? 20 : kind === 'bloom' ? 8 : 3,
      score: kind === 'nectar' ? 50 : kind === 'bloom' ? 16 : 6,
      stamina: kind === 'nectar' ? 30 : kind === 'bloom' ? 12 : 5,
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * (kind === 'nectar' ? 1.8 : 1.1),
      color:
        opts?.color ??
        (kind === 'nectar'
          ? '#ffd86b'
          : kind === 'bloom'
          ? '#7bf5ff'
          : paletteMotes[Math.floor(Math.random() * paletteMotes.length)]),
      shape:
        kind === 'nectar'
          ? 'star'
          : shapes[Math.floor(Math.random() * shapes.length)],
      age: 0,
      edibleDelay: opts?.edibleDelay ?? 0,
    };
  }

  public spawnFood(kind: FoodKind, nearPos?: { x: number; y: number }): void {
    if (this.foods.length >= MAX_FOOD_COUNT) return;
    const pos = nearPos ?? randomInCircle(WORLD_RADIUS - 70);
    this.foods.push(this.createFoodItem(kind, pos));
  }

  private scatterRemnantFood(prey: Creature, eater: Creature): void {
    const preyTier = getSpeciesTier(prey.level);
    const dropCount = 3 + prey.level * 2;
    const maxWithDrops = MAX_FOOD_COUNT + 90;

    for (let i = 0; i < dropCount; i++) {
      if (this.foods.length >= maxWithDrops) break;
      const baseAngle =
        (i * Math.PI * 2) / dropCount + (Math.random() - 0.5) * 0.45;
      const spawnDist = eater.radius * 0.8 + 14 + Math.random() * 20;
      const fx = prey.x + Math.cos(baseAngle) * spawnDist;
      const fy = prey.y + Math.sin(baseAngle) * spawnDist;
      const burstSpeed = 140 + Math.random() * 120;

      // Clamp within arena wall
      const distFromOrigin = Math.hypot(fx, fy);
      const maxWall = WORLD_RADIUS - 40;
      const clampedX = distFromOrigin > maxWall ? (fx / distFromOrigin) * maxWall : fx;
      const clampedY = distFromOrigin > maxWall ? (fy / distFromOrigin) * maxWall : fy;

      const kind: FoodKind = prey.level >= 4 && i < 2 ? 'bloom' : 'mote';
      this.foods.push(
        this.createFoodItem(kind, { x: clampedX, y: clampedY }, {
          vx: Math.cos(baseAngle) * burstSpeed,
          vy: Math.sin(baseAngle) * burstSpeed,
          color: preyTier.palette.rim,
          edibleDelay: 0.65,
        })
      );
    }
  }

  public triggerFoodWave(): void {
    this.foodWaveNumber += 1;
    let spawned = 0;
    for (let i = 0; i < WAVE_FOOD_COUNT; i++) {
      if (this.foods.length >= MAX_FOOD_COUNT) break;
      const roll = Math.random();
      const kind: FoodKind = roll < 0.14 ? 'nectar' : roll < 0.42 ? 'bloom' : 'mote';
      this.spawnFood(kind);
      spawned++;
    }
    this.wavePulses.push({
      x: this.player.x,
      y: this.player.y,
      radius: 40,
      maxRadius: 950,
      color: '#7ef9ff',
      alpha: 0.65,
    });
    if (spawned > 0) {
      this.floatingTexts.push({
        x: this.player.x,
        y: this.player.y - this.player.radius - 28,
        vy: -26,
        text: `✦ 第 ${this.foodWaveNumber} 次星尘潮汐 · 食物刷新！`,
        color: '#88f7ff',
        life: 0,
        maxLife: 2.3,
        scale: 1.1,
      });
    }
    this.callbacks.onFoodWave?.();
  }

  public step(rawDt: number, input: InputState): void {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.worldTime += dt;

    if (this.phase === 'menu') {
      // Gentle living background showcase in menu
      this.stepSanctuary(dt);
      this.stepFoods(dt);
      for (const c of this.creatures) {
        if (!c.isPlayer) {
          this.updateAI(c, dt);
          this.stepCreaturePhysics(c, dt);
        } else {
          c.wobblePhase += dt * 3.2;
          c.angle = normalizeAngle(c.angle + dt * 0.25);
        }
      }
      this.stepEffects(dt);
      return;
    }

    if (this.phase !== 'playing') {
      return;
    }

    this.survivalTime += dt;
    this.activeControlSource = input.steerSource;

    // 1-minute Food Tide countdown
    this.foodWaveTimer -= dt;
    if (this.foodWaveTimer <= 0) {
      this.foodWaveTimer += FOOD_WAVE_INTERVAL;
      this.triggerFoodWave();
    }

    // Soft ambient floor so ecosystem never runs dry between 60s food tides
    this.ambientFoodTimer += dt;
    if (this.ambientFoodTimer >= 0.85) {
      this.ambientFoodTimer = 0;
      if (this.foods.length < MIN_AMBIENT_FOOD) {
        this.spawnFood(Math.random() < 0.18 ? 'bloom' : 'mote');
        this.spawnFood('mote');
        this.spawnFood('mote');
        this.spawnFood('mote');
      }
    }

    // Keep AI ecosystem alive
    this.spawnCheckTimer += dt;
    if (this.spawnCheckTimer >= 0.9) {
      this.spawnCheckTimer = 0;
      const aiCount = this.creatures.length - 1;
      if (aiCount < TARGET_CREATURE_COUNT) {
        const deficit = Math.min(3, TARGET_CREATURE_COUNT - aiCount);
        for (let i = 0; i < deficit; i++) {
          this.spawnEcosystemCreature(false);
        }
      }
    }

    this.stepSanctuary(dt);
    this.stepFoods(dt);
    this.stepPlayerInput(dt, input);

    for (const c of this.creatures) {
      if (!c.isPlayer) {
        this.updateAI(c, dt);
      }
      this.stepCreaturePhysics(c, dt);
    }

    this.handleFoodCollisions();
    this.handleCreatureCollisions();
    this.updateThreatCheck();
    this.stepCamera(dt);
    this.stepEffects(dt);
  }

  private stepSanctuary(dt: number): void {
    for (const ring of this.sanctuaryRings) {
      ring.phase += dt * 1.1;
    }
  }

  private stepFoods(dt: number): void {
    const boundary = WORLD_RADIUS - 36;
    for (const food of this.foods) {
      food.age += dt;
      food.driftPhase += food.driftFreq * dt;
      food.rotation += food.spin * dt;

      if (food.edibleDelay > 0) {
        food.edibleDelay = Math.max(0, food.edibleDelay - dt);
        // Smooth scatter deceleration into gentle drifting food
        const damp = Math.pow(0.06, dt);
        food.vx *= damp;
        food.vy *= damp;
      } else {
        // Random gentle wandering acceleration
        const swirlAngle =
          Math.sin(food.driftPhase) * 1.4 + Math.cos(food.driftPhase * 0.63) * 0.9;
        food.vx += Math.cos(swirlAngle) * 14 * dt;
        food.vy += Math.sin(swirlAngle) * 14 * dt;

        // Clamp drift speed
        const maxDrift = food.kind === 'nectar' ? 42 : 30;
        const speed = Math.hypot(food.vx, food.vy);
        if (speed > maxDrift) {
          food.vx = (food.vx / speed) * maxDrift;
          food.vy = (food.vy / speed) * maxDrift;
        }
      }

      food.x += food.vx * dt;
      food.y += food.vy * dt;

      // Enclosed circular barrier soft reflection
      const dist = Math.hypot(food.x, food.y);
      if (dist > boundary) {
        const nx = food.x / dist;
        const ny = food.y / dist;
        food.x = nx * boundary;
        food.y = ny * boundary;
        const dot = food.vx * nx + food.vy * ny;
        if (dot > 0) {
          food.vx -= 2 * dot * nx;
          food.vy -= 2 * dot * ny;
        }
      }
    }
  }

  private stepPlayerInput(dt: number, input: InputState): void {
    const p = this.player;
    if (input.steerAngle !== null) {
      p.targetAngle = input.steerAngle;
      const tier = getSpeciesTier(p.level);
      const turnMult = p.dashTimer > 0 ? 0.78 : 1.38;
      p.angle = rotateToward(p.angle, p.targetAngle, tier.turnRate * turnMult * dt);
    }

    if (
      input.dashRequested &&
      p.dashTimer <= 0 &&
      p.dashCooldown <= 0 &&
      p.stamina >= DASH_STAMINA_COST
    ) {
      this.activateDash(p);
    }
  }

  private activateDash(c: Creature): void {
    c.dashTimer = c.isPlayer ? DASH_DURATION : AI_DASH_DURATION;
    c.dashCooldown = c.isPlayer ? DASH_COOLDOWN : AI_DASH_COOLDOWN;
    c.stamina = Math.max(0, c.stamina - DASH_STAMINA_COST);
    c.squash = 1;

    const tier = getSpeciesTier(c.level);
    for (let i = 0; i < (c.isPlayer ? 14 : 6); i++) {
      const spread = (Math.random() - 0.5) * 1.1;
      const backAngle = c.angle + Math.PI + spread;
      const spd = 80 + Math.random() * 140;
      this.particles.push({
        x: c.x + Math.cos(c.angle + Math.PI) * c.radius * 0.75,
        y: c.y + Math.sin(c.angle + Math.PI) * c.radius * 0.75,
        vx: Math.cos(backAngle) * spd,
        vy: Math.sin(backAngle) * spd,
        radius: 2.5 + Math.random() * 4,
        color: tier.palette.rim,
        alpha: 0.9,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
        shape: 'diamond',
      });
    }

    if (c.isPlayer) {
      this.camera.shake = Math.max(this.camera.shake, 4);
      this.callbacks.onDash?.();
    }
  }

  private updateAI(c: Creature, dt: number): void {
    c.aiThinkTimer -= dt;
    if (c.aiThinkTimer <= 0) {
      c.aiThinkTimer = 0.16 + Math.random() * 0.12;
      const senseRadius = 320 + c.level * 58;
      const senseSq = senseRadius * senseRadius;
      const threatSenseRadius = 190 + c.level * 24;
      const threatSenseSq = threatSenseRadius * threatSenseRadius;

      let nearestThreat: Creature | null = null;
      let nearestThreatDistSq = Infinity;
      let nearestPrey: Creature | null = null;
      let nearestPreyDistSq = Infinity;

      for (const other of this.creatures) {
        if (other.id === c.id) continue;
        const dx = other.x - c.x;
        const dy = other.y - c.y;
        const dSq = dx * dx + dy * dy;
        if (dSq > senseSq) continue;

        if (other.level > c.level) {
          if (dSq <= threatSenseSq && dSq < nearestThreatDistSq) {
            nearestThreatDistSq = dSq;
            nearestThreat = other;
          }
        } else if (other.level < c.level && other.spawnProtection <= 0) {
          if (dSq < nearestPreyDistSq) {
            nearestPreyDistSq = dSq;
            nearestPrey = other;
          }
        }
      }

      if (nearestThreat) {
        // Flee away from predator with organic panic wiggle
        const fleeAngle =
          Math.atan2(c.y - nearestThreat.y, c.x - nearestThreat.x) +
          Math.sin(this.worldTime * 3.2 + c.id) * 0.2;
        c.targetAngle = fleeAngle;
        if (
          nearestThreatDistSq < (c.radius + nearestThreat.radius + 95) ** 2 &&
          c.stamina >= 80 &&
          c.dashCooldown <= 0 &&
          Math.random() < 0.14
        ) {
          this.activateDash(c);
        }
      } else if (nearestPrey) {
        c.targetAngle = Math.atan2(nearestPrey.y - c.y, nearestPrey.x - c.x);
        if (
          nearestPreyDistSq < (c.radius + nearestPrey.radius + 115) ** 2 &&
          c.stamina >= 75 &&
          c.dashCooldown <= 0 &&
          Math.random() < 0.16
        ) {
          this.activateDash(c);
        }
      } else {
        // Seek nearest attractive food
        let bestFood: FoodItem | null = null;
        let bestScore = -Infinity;
        for (const f of this.foods) {
          const dx = f.x - c.x;
          const dy = f.y - c.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > senseSq) continue;
          const valueWeight = f.kind === 'nectar' ? 3.2 : f.kind === 'bloom' ? 1.7 : 1;
          const candidateScore = (valueWeight * 10000) / (dSq + 2500);
          if (candidateScore > bestScore) {
            bestScore = candidateScore;
            bestFood = f;
          }
        }

        if (bestFood) {
          c.targetAngle = Math.atan2(bestFood.y - c.y, bestFood.x - c.x);
        } else {
          // Gentle organic wandering
          c.aiWanderAngle = normalizeAngle(
            c.aiWanderAngle + (Math.random() - 0.5) * 1.15
          );
          c.targetAngle = c.aiWanderAngle;
        }
      }

      // Steer back inward near boundary
      const distFromCenter = Math.hypot(c.x, c.y);
      if (distFromCenter > WORLD_RADIUS * 0.82) {
        const inward = Math.atan2(-c.y, -c.x);
        c.targetAngle = inward;
        c.aiWanderAngle = inward;
      }
    }

    const tier = getSpeciesTier(c.level);
    c.angle = rotateToward(c.angle, c.targetAngle, tier.turnRate * 1.05 * dt);
  }

  private stepCreaturePhysics(c: Creature, dt: number): void {
    const tier = getSpeciesTier(c.level);
    c.wobblePhase += dt * (c.dashTimer > 0 ? 12 : 4.6);
    c.squash = Math.max(0, c.squash - dt * 2.8);
    c.eatFlash = Math.max(0, c.eatFlash - dt * 3.5);
    c.levelUpFlash = Math.max(0, c.levelUpFlash - dt * 1.6);
    c.spawnProtection = Math.max(0, c.spawnProtection - dt);
    c.dashCooldown = Math.max(0, c.dashCooldown - dt);

    c.blinkTimer -= dt;
    if (c.blinkTimer <= -0.14) {
      c.blinkTimer = 2.0 + Math.random() * 3.6;
    }

    if (c.dashTimer > 0) {
      c.dashTimer = Math.max(0, c.dashTimer - dt);
    } else {
      c.stamina = Math.min(100, c.stamina + STAMINA_REGEN_PER_SEC * dt);
    }

    // Smoothly grow radius toward tier target
    const ascensionBonus = Math.min(24, c.ascension * 3);
    c.targetRadius = tier.baseRadius + ascensionBonus;
    c.radius = lerp(c.radius, c.targetRadius, Math.min(1, dt * 6));

    const dashMult = c.dashTimer > 0
      ? c.isPlayer
        ? DASH_SPEED_MULT
        : AI_DASH_SPEED_MULT
      : 1;
    const playerMult = c.isPlayer ? PLAYER_BASE_SPEED_MULT : 1;
    const speed =
      tier.baseSpeed *
      playerMult *
      dashMult *
      (1 + Math.min(0.12, c.ascension * 0.02));

    c.vx = Math.cos(c.angle) * speed;
    c.vy = Math.sin(c.angle) * speed;

    c.x += c.vx * dt;
    c.y += c.vy * dt;

    // Enclosed circular boundary collision
    const maxR = WORLD_RADIUS - c.radius;
    const dist = Math.hypot(c.x, c.y);
    if (dist > maxR && dist > 0.001) {
      const nx = c.x / dist;
      const ny = c.y / dist;
      c.x = nx * maxR;
      c.y = ny * maxR;

      // Reflect heading softly along wall tangent
      const dot = Math.cos(c.angle) * nx + Math.sin(c.angle) * ny;
      if (dot > 0) {
        const rx = Math.cos(c.angle) - 2 * dot * nx;
        const ry = Math.sin(c.angle) - 2 * dot * ny;
        c.angle = Math.atan2(ry, rx);
        c.targetAngle = c.angle;
      }
    }

    // Update motion trail
    if (c.isPlayer || c.dashTimer > 0) {
      c.trail.unshift({ x: c.x, y: c.y });
      if (c.trail.length > (c.dashTimer > 0 ? 14 : 8)) {
        c.trail.pop();
      }
    } else if (c.trail.length > 0) {
      c.trail.pop();
    }
  }

  private handleFoodCollisions(): void {
    for (let i = this.foods.length - 1; i >= 0; i--) {
      const f = this.foods[i];
      if (f.edibleDelay > 0) continue;
      let eatenBy: Creature | null = null;

      for (const c of this.creatures) {
        const eatDist = c.radius + f.radius * 0.85;
        const dx = c.x - f.x;
        const dy = c.y - f.y;
        if (dx * dx + dy * dy <= eatDist * eatDist) {
          eatenBy = c;
          break;
        }
      }

      if (eatenBy) {
        this.foods.splice(i, 1);
        eatenBy.eatFlash = 1;
        eatenBy.stamina = Math.min(100, eatenBy.stamina + f.stamina);
        this.grantXp(eatenBy, f.xp);

        // Emit subtle sparkle particles
        for (let k = 0; k < (f.kind === 'nectar' ? 10 : 4); k++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 40 + Math.random() * 90;
          this.particles.push({
            x: f.x,
            y: f.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            radius: f.kind === 'nectar' ? 3.5 : 2.2,
            color: f.color,
            alpha: 1,
            life: 0,
            maxLife: 0.35 + Math.random() * 0.25,
            shape: 'diamond',
          });
        }

        if (eatenBy.isPlayer) {
          this.foodEaten += 1;
          const gainedScore = Math.round(f.score * (1 + eatenBy.ascension * 0.25));
          this.score += gainedScore;
          if (f.kind !== 'mote') {
            this.floatingTexts.push({
              x: f.x,
              y: f.y - 10,
              vy: -32,
              text: f.kind === 'nectar' ? `★ +${f.xp} XP` : `+${f.xp} XP`,
              color: f.color,
              life: 0,
              maxLife: 1.0,
              scale: f.kind === 'nectar' ? 1.1 : 0.9,
            });
          }
          this.callbacks.onEatFood?.(f.kind);
        }
      }
    }
  }

  private handleCreatureCollisions(): void {
    const deadIds = new Set<number>();

    for (let i = 0; i < this.creatures.length; i++) {
      const a = this.creatures[i];
      if (deadIds.has(a.id)) continue;

      for (let j = i + 1; j < this.creatures.length; j++) {
        const b = this.creatures[j];
        if (deadIds.has(b.id)) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;

        if (a.level === b.level) {
          const minSep = a.radius + b.radius;
          if (distSq < minSep * minSep && distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const overlap = (minSep - dist) * 0.5;
            const nx = dx / dist;
            const ny = dy / dist;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;
          }
          continue;
        }

        const eater = a.level > b.level ? a : b;
        const prey = a.level > b.level ? b : a;
        const eatThreshold =
          eater.dashTimer > 0
            ? eater.radius * 0.92 + prey.radius * 0.42
            : eater.radius * 0.84 + prey.radius * 0.36;

        if (distSq <= eatThreshold * eatThreshold) {
          if (prey.spawnProtection > 0) {
            // Soft repel if prey still has spawn protection
            const dist = Math.max(1, Math.sqrt(distSq));
            const push = (eater.radius + prey.radius - dist) * 0.5;
            const nx = (prey.x - eater.x) / dist;
            const ny = (prey.y - eater.y) / dist;
            prey.x += nx * push;
            prey.y += ny * push;
            continue;
          }

          deadIds.add(prey.id);
          this.scatterRemnantFood(prey, eater);
          const preyTier = getSpeciesTier(prey.level);
          eater.eatFlash = 1;
          eater.squash = 0.72;
          eater.stamina = Math.min(100, eater.stamina + 28);
          this.grantXp(eater, preyTier.xpReward);

          // Burst jelly droplets
          const count = 14 + prey.level * 4;
          for (let k = 0; k < count; k++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 60 + Math.random() * 190;
            this.particles.push({
              x: prey.x,
              y: prey.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              radius: 3 + Math.random() * (3 + prey.level),
              color: preyTier.palette.rim,
              alpha: 0.95,
              life: 0,
              maxLife: 0.45 + Math.random() * 0.35,
              shape: k % 3 === 0 ? 'diamond' : 'circle',
            });
          }

          if (eater.isPlayer) {
            this.creaturesEaten += 1;
            const gainedScore = Math.round(
              preyTier.scoreReward * (1 + eater.ascension * 0.25)
            );
            this.score += gainedScore;
            this.camera.shake = Math.max(this.camera.shake, 5 + prey.level * 1.4);
            this.floatingTexts.push({
              x: prey.x,
              y: prey.y - prey.radius * 0.5,
              vy: -42,
              text: `吞噬 Lv.${prey.level} · +${preyTier.xpReward} XP`,
              color: '#ffe28a',
              life: 0,
              maxLife: 1.35,
              scale: 1.15,
            });
            this.callbacks.onEatCreature?.(prey.level);
          }

          if (prey.isPlayer) {
            this.handlePlayerDeath(eater);
            break;
          }
        }
      }
    }

    if (deadIds.size > 0) {
      this.creatures = this.creatures.filter((c) => !deadIds.has(c.id));
    }
  }

  private grantXp(creature: Creature, amount: number): void {
    creature.xp += amount;

    while (creature.level < MAX_SPECIES_LEVEL) {
      const currentTier = getSpeciesTier(creature.level);
      if (creature.xp < currentTier.xpToNext) break;

      creature.xp -= currentTier.xpToNext;
      creature.level += 1;
      creature.levelUpFlash = 1;
      creature.stamina = 100;
      const nextTier = getSpeciesTier(creature.level);

      if (creature.isPlayer) {
        this.score += creature.level * 250;
        this.camera.shake = Math.max(this.camera.shake, 9);
        this.wavePulses.push({
          x: creature.x,
          y: creature.y,
          radius: creature.radius,
          maxRadius: creature.radius * 5.2,
          color: nextTier.palette.glow,
          alpha: 0.9,
        });
        this.floatingTexts.push({
          x: creature.x,
          y: creature.y - creature.radius - 22,
          vy: -36,
          text: `进化! Lv.${creature.level} ${nextTier.name}`,
          color: nextTier.palette.rim,
          life: 0,
          maxLife: 2.1,
          scale: 1.35,
        });
        this.callbacks.onLevelUp?.(creature.level);
      }
    }

    // Endless ascension after reaching max tier (Lv.7)
    if (creature.level === MAX_SPECIES_LEVEL) {
      const maxTier = getSpeciesTier(MAX_SPECIES_LEVEL);
      while (creature.xp >= maxTier.xpToNext) {
        creature.xp -= maxTier.xpToNext;
        creature.ascension += 1;
        creature.levelUpFlash = 1;
        creature.stamina = 100;
        if (creature.isPlayer) {
          this.score += 1200 * creature.ascension;
          this.wavePulses.push({
            x: creature.x,
            y: creature.y,
            radius: creature.radius,
            maxRadius: creature.radius * 5.5,
            color: '#fff2a6',
            alpha: 0.95,
          });
          this.floatingTexts.push({
            x: creature.x,
            y: creature.y - creature.radius - 24,
            vy: -38,
            text: `星渊升华 ★${creature.ascension}`,
            color: '#fff4b8',
            life: 0,
            maxLife: 2.2,
            scale: 1.4,
          });
          this.callbacks.onLevelUp?.(MAX_SPECIES_LEVEL + creature.ascension);
        }
      }
    }
  }

  private handlePlayerDeath(killer: Creature): void {
    this.phase = 'gameover';
    this.killerName = killer.name;
    this.killerLevel = killer.level;

    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      writeStorageNumber(STORAGE_BEST_SCORE_KEY, this.bestScore);
    }
    if (this.survivalTime > this.bestTime) {
      this.bestTime = this.survivalTime;
      writeStorageNumber(STORAGE_BEST_TIME_KEY, this.bestTime);
    }

    this.camera.shake = 14;
    this.callbacks.onGameOver?.();
  }

  private updateThreatCheck(): void {
    const p = this.player;
    const warnDist = 290 + p.radius * 2.2;
    const warnDistSq = warnDist * warnDist;
    let found = false;
    for (const c of this.creatures) {
      if (c.isPlayer || c.level <= p.level) continue;
      const dx = c.x - p.x;
      const dy = c.y - p.y;
      if (dx * dx + dy * dy <= warnDistSq) {
        found = true;
        break;
      }
    }
    this.threatNearby = found;
  }

  private stepCamera(dt: number): void {
    const p = this.player;
    const tier = getSpeciesTier(p.level);
    const lookAhead = p.dashTimer > 0 ? 52 : 26;
    const targetX = p.x + Math.cos(p.angle) * lookAhead;
    const targetY = p.y + Math.sin(p.angle) * lookAhead;

    this.camera.x = lerp(this.camera.x, targetX, Math.min(1, dt * 6.5));
    this.camera.y = lerp(this.camera.y, targetY, Math.min(1, dt * 6.5));

    const ascensionZoomAdjust = Math.max(0.4, tier.cameraZoom - p.ascension * 0.015);
    const dashZoomOffset = p.dashTimer > 0 ? -0.04 : 0;
    const targetZoom = Math.max(0.38, ascensionZoomAdjust + dashZoomOffset);
    this.camera.zoom = lerp(this.camera.zoom, targetZoom, Math.min(1, dt * 2.8));
    this.camera.shake = Math.max(0, this.camera.shake - dt * 24);
  }

  private stepEffects(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= Math.pow(0.2, dt);
      pt.vy *= Math.pow(0.2, dt);
      pt.alpha = 1 - pt.life / pt.maxLife;
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life += dt;
      if (ft.life >= ft.maxLife) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
    }

    for (let i = this.wavePulses.length - 1; i >= 0; i--) {
      const wp = this.wavePulses[i];
      wp.radius = lerp(wp.radius, wp.maxRadius, Math.min(1, dt * 3.4));
      wp.alpha -= dt * 0.55;
      if (wp.alpha <= 0.02) {
        this.wavePulses.splice(i, 1);
      }
    }
  }

  public getWorldTime(): number {
    return this.worldTime;
  }

  public getHudSnapshot(): HudSnapshot {
    const p = this.player;
    const tier = getSpeciesTier(p.level);
    return {
      phase: this.phase,
      score: this.score,
      bestScore: Math.max(this.bestScore, this.score),
      survivalTime: this.survivalTime,
      bestTime: Math.max(this.bestTime, this.survivalTime),
      level: p.level,
      ascension: p.ascension,
      speciesName: tier.name,
      xp: Math.floor(p.xp),
      xpToNext: tier.xpToNext,
      stamina: Math.round(p.stamina),
      dashReady: p.dashCooldown <= 0 && p.stamina >= DASH_STAMINA_COST,
      foodWaveCountdown: Math.max(0, Math.ceil(this.foodWaveTimer)),
      foodWaveNumber: this.foodWaveNumber,
      creaturesEaten: this.creaturesEaten,
      foodEaten: this.foodEaten,
      foodCount: this.foods.length,
      creatureCount: this.creatures.length,
      activeControlSource: this.activeControlSource,
      cameraZoom: this.camera.zoom,
      killerName: this.killerName,
      killerLevel: this.killerLevel,
      threatNearby: this.threatNearby,
    };
  }
}
