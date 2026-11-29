import { describe, expect, it, vi } from 'vitest';
import {
  AI_DASH_SPEED_MULT,
  DASH_SPEED_MULT,
  DASH_STAMINA_COST,
  FOOD_WAVE_INTERVAL,
  GameEngine,
  INITIAL_FOOD_COUNT,
  PLAYER_BASE_SPEED_MULT,
  WORLD_RADIUS,
} from '../src/game/engine';
import { getSpeciesTier } from '../src/game/species';
import type { InputState } from '../src/game/types';

function neutralInput(overrides: Partial<InputState> = {}): InputState {
  return {
    controlMode: 'mouse',
    steerAngle: null,
    steerSource: 'mouse',
    dashRequested: false,
    pauseToggleRequested: false,
    pointerScreenX: 0,
    pointerScreenY: 0,
    pointerActive: false,
    ...overrides,
  };
}

describe('GameEngine ecology, controls, and 60s food tide', () => {
  it('moves player continuously forward and steers toward target angle', () => {
    const engine = new GameEngine();
    engine.startNewRun();
    engine.creatures = [engine.player];
    engine.foods = [];
    engine.player.x = 0;
    engine.player.y = 0;
    engine.player.angle = 0;

    // Without steering input, player still swims forward along current angle
    engine.step(0.05, neutralInput({ steerAngle: null }));
    expect(engine.player.x).toBeGreaterThan(5);

    // With downward steering input, player turns toward +PI/2
    for (let i = 0; i < 15; i++) {
      engine.step(0.04, neutralInput({ steerAngle: Math.PI / 2 }));
    }
    expect(engine.player.angle).toBeGreaterThan(0.9);
    expect(engine.player.y).toBeGreaterThan(20);
  });

  it('triggers dash burst on request and consumes stamina', () => {
    const onDash = vi.fn();
    const engine = new GameEngine({ onDash });
    engine.startNewRun();
    engine.creatures = [engine.player];
    engine.player.stamina = 100;

    engine.step(0.016, neutralInput({ dashRequested: true }));

    expect(onDash).toHaveBeenCalledTimes(1);
    expect(engine.player.dashTimer).toBeGreaterThan(0);
    expect(engine.player.stamina).toBeLessThanOrEqual(100 - DASH_STAMINA_COST + 1);
  });

  it('keeps creatures inside the enclosed sanctuary boundary', () => {
    const engine = new GameEngine();
    engine.startNewRun();
    engine.creatures = [engine.player];
    engine.player.x = WORLD_RADIUS - 2;
    engine.player.y = 0;
    engine.player.angle = 0;

    for (let i = 0; i < 10; i++) {
      engine.step(0.03, neutralInput({ steerAngle: 0 }));
    }

    const dist = Math.hypot(engine.player.x, engine.player.y);
    expect(dist).toBeLessThanOrEqual(WORLD_RADIUS - engine.player.radius + 0.5);
  });

  it('allows higher-level creature to eat lower-level creature, gain XP, and level up', () => {
    const onEatCreature = vi.fn();
    const onLevelUp = vi.fn();
    const engine = new GameEngine({ onEatCreature, onLevelUp });
    engine.startNewRun();

    engine.player.level = 2;
    engine.player.radius = getSpeciesTier(2).baseRadius;
    engine.player.xp = 135; // Lv.2 needs 150 XP -> eating Lv.1 (+30 XP) levels up!
    engine.player.x = 0;
    engine.player.y = 0;

    const prey = engine.creatures.find((c) => !c.isPlayer)!;
    prey.level = 1;
    prey.radius = getSpeciesTier(1).baseRadius;
    prey.spawnProtection = 0;
    prey.x = 4;
    prey.y = 0;

    engine.creatures = [engine.player, prey];
    engine.foods = [];

    engine.step(0.016, neutralInput());

    expect(onEatCreature).toHaveBeenCalledWith(1);
    expect(onLevelUp).toHaveBeenCalledWith(3);
    expect(engine.player.level).toBe(3);
    expect(engine.creatures).toHaveLength(1);
  });

  it('ends the run when a higher-level creature eats the player', () => {
    const onGameOver = vi.fn();
    const engine = new GameEngine({ onGameOver });
    engine.startNewRun();
    engine.player.spawnProtection = 0;
    engine.player.x = 0;
    engine.player.y = 0;

    const predator = engine.creatures.find((c) => !c.isPlayer)!;
    predator.level = 4;
    predator.radius = getSpeciesTier(4).baseRadius;
    predator.x = 5;
    predator.y = 0;

    engine.creatures = [engine.player, predator];
    engine.foods = [];

    engine.step(0.016, neutralInput());

    expect(engine.phase).toBe('gameover');
    expect(onGameOver).toHaveBeenCalledTimes(1);
  });

  it('refreshes drifting food every 60 seconds and allows all tiers to eat food', () => {
    const onFoodWave = vi.fn();
    const engine = new GameEngine({ onFoodWave });
    engine.startNewRun();
    engine.creatures = [engine.player];
    engine.foods = [];
    engine.foodWaveTimer = 0.02;

    // Cross the 60s countdown threshold
    engine.step(0.03, neutralInput());
    expect(onFoodWave).toHaveBeenCalledTimes(1);
    expect(engine.foods.length).toBeGreaterThan(20);
    expect(engine.foodWaveTimer).toBeGreaterThan(FOOD_WAVE_INTERVAL - 0.1);

    // Ensure food drifts randomly on subsequent step
    const sampleFood = engine.foods[0];
    const startX = sampleFood.x;
    const startY = sampleFood.y;
    engine.step(0.04, neutralInput());
    const moved = Math.hypot(sampleFood.x - startX, sampleFood.y - startY);
    expect(moved).toBeGreaterThan(0);

    // Ensure max-level creature (Lv.7) can still eat food
    engine.player.level = 7;
    engine.player.radius = getSpeciesTier(7).baseRadius;
    engine.player.xp = 0;
    sampleFood.x = engine.player.x;
    sampleFood.y = engine.player.y;
    const beforeCount = engine.foods.length;

    engine.step(0.016, neutralInput());
    expect(engine.foods.length).toBeLessThan(beforeCount);
    expect(engine.player.xp).toBeGreaterThan(0);
  });

  it('zooms camera out dynamically as player evolves', () => {
    const engine = new GameEngine();
    engine.startNewRun();
    const lv1Zoom = engine.camera.zoom;

    engine.player.level = 6;
    for (let i = 0; i < 40; i++) {
      engine.step(0.04, neutralInput());
    }

    expect(engine.camera.zoom).toBeLessThan(lv1Zoom - 0.25);
  });

  it('spawns abundant food at start with lower XP per food and supports pause-to-menu reset', () => {
    const engine = new GameEngine();
    engine.startNewRun();

    expect(engine.foods.length).toBe(INITIAL_FOOD_COUNT);
    expect(engine.foods.length).toBeGreaterThanOrEqual(300);

    const nearbyStarterFood = engine.foods.filter(
      (f) => Math.hypot(f.x, f.y) <= 550
    );
    expect(nearbyStarterFood.length).toBeGreaterThanOrEqual(20);

    const mote = engine.foods.find((f) => f.kind === 'mote');
    expect(mote?.xp).toBe(3);

    engine.togglePause();
    expect(engine.phase).toBe('paused');
    engine.resetWorld('menu');
    expect(engine.phase).toBe('menu');
  });

  it('scatters remnant food when a slime is devoured so lower tiers can scavenge', () => {
    const engine = new GameEngine();
    engine.startNewRun();

    engine.player.level = 3;
    engine.player.radius = getSpeciesTier(3).baseRadius;
    engine.player.x = 0;
    engine.player.y = 0;

    const prey = engine.creatures.find((c) => !c.isPlayer)!;
    prey.level = 2;
    prey.radius = getSpeciesTier(2).baseRadius;
    prey.spawnProtection = 0;
    prey.x = 6;
    prey.y = 0;

    // Add a small scavenger nearby to eat dropped food after scatter delay
    const scavenger = engine.creatures.find((c) => !c.isPlayer && c.id !== prey.id)!;
    scavenger.level = 1;
    scavenger.radius = getSpeciesTier(1).baseRadius;
    scavenger.x = 500;
    scavenger.y = 500;

    engine.creatures = [engine.player, prey, scavenger];
    engine.foods = [];

    engine.step(0.016, neutralInput());

    // Devoured Lv.2 slime scatters 3 + 2*2 = 7 food droplets around the site
    expect(engine.foods.length).toBe(7);
    expect(engine.foods.every((f) => f.edibleDelay > 0)).toBe(true);

    // After scatter delay elapses, dropped food becomes edible for all tiers
    for (let i = 0; i < 20; i++) {
      engine.step(0.04, neutralInput());
    }
    expect(engine.foods.some((f) => f.edibleDelay === 0)).toBe(true);
  });

  it('keeps smaller creatures faster and gives the player a slight overall speed edge over AI', () => {
    const lv1 = getSpeciesTier(1);
    const lv2 = getSpeciesTier(2);
    const lv3 = getSpeciesTier(3);
    const lv5 = getSpeciesTier(5);

    // Restored original curve: smaller tiers move faster than huge predators
    expect(lv1.baseSpeed).toBeGreaterThan(lv3.baseSpeed);
    expect(lv3.baseSpeed).toBeGreaterThan(lv5.baseSpeed);
    expect(lv1.turnRate).toBeGreaterThan(lv5.turnRate);

    // Player gets slight speed advantage so Lv.N player catches Lv.(N-1) AI and outruns Lv.(N+1) predators
    expect(PLAYER_BASE_SPEED_MULT).toBeGreaterThan(1);
    expect(lv2.baseSpeed * PLAYER_BASE_SPEED_MULT).toBeGreaterThan(lv1.baseSpeed);
    expect(lv1.baseSpeed * PLAYER_BASE_SPEED_MULT).toBeGreaterThan(lv2.baseSpeed);
    expect(DASH_SPEED_MULT).toBeGreaterThan(AI_DASH_SPEED_MULT);
  });
});
