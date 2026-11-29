import { describe, expect, it } from 'vitest';
import {
  classifyHandPosture,
  GestureStateMachine,
  type LandmarkPoint,
} from '../src/input/gestureController';

function makeHandLandmarks(mode: 'open' | 'fist' | 'point'): LandmarkPoint[] {
  // Base 21 landmarks normalized around palm (0.5, 0.7)
  const lm: LandmarkPoint[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  // Wrist (0) and MCPs (5, 9, 13, 17)
  lm[0] = { x: 0.5, y: 0.78 };
  lm[1] = { x: 0.44, y: 0.74 };
  lm[2] = { x: 0.4, y: 0.69 };
  lm[5] = { x: 0.44, y: 0.61 };
  lm[9] = { x: 0.49, y: 0.6 };
  lm[13] = { x: 0.54, y: 0.61 };
  lm[17] = { x: 0.59, y: 0.63 };

  if (mode === 'open') {
    // Thumb spread far out
    lm[3] = { x: 0.36, y: 0.64 };
    lm[4] = { x: 0.31, y: 0.59 };
    // All 4 fingers extended upward
    lm[6] = { x: 0.43, y: 0.52 };
    lm[8] = { x: 0.42, y: 0.39 };
    lm[10] = { x: 0.49, y: 0.5 };
    lm[12] = { x: 0.49, y: 0.36 };
    lm[14] = { x: 0.55, y: 0.51 };
    lm[16] = { x: 0.56, y: 0.38 };
    lm[18] = { x: 0.61, y: 0.53 };
    lm[20] = { x: 0.63, y: 0.42 };
  } else if (mode === 'fist') {
    lm[3] = { x: 0.44, y: 0.66 };
    lm[4] = { x: 0.48, y: 0.64 };
    // All 4 fingertips curled back near palm center
    lm[6] = { x: 0.44, y: 0.55 };
    lm[8] = { x: 0.45, y: 0.64 };
    lm[10] = { x: 0.49, y: 0.54 };
    lm[12] = { x: 0.49, y: 0.64 };
    lm[14] = { x: 0.54, y: 0.55 };
    lm[16] = { x: 0.53, y: 0.64 };
    lm[18] = { x: 0.58, y: 0.57 };
    lm[20] = { x: 0.57, y: 0.65 };
  } else {
    // Index finger extended, other fingers curled
    lm[3] = { x: 0.43, y: 0.66 };
    lm[4] = { x: 0.46, y: 0.64 };
    lm[6] = { x: 0.44, y: 0.5 };
    lm[8] = { x: 0.44, y: 0.37 };
    lm[10] = { x: 0.49, y: 0.55 };
    lm[12] = { x: 0.49, y: 0.65 };
    lm[14] = { x: 0.54, y: 0.56 };
    lm[16] = { x: 0.54, y: 0.65 };
    lm[18] = { x: 0.58, y: 0.57 };
    lm[20] = { x: 0.57, y: 0.65 };
  }
  return lm;
}

describe('Hand gesture classification and state machine', () => {
  it('classifies open palm, closed fist, and index pointing accurately', () => {
    expect(classifyHandPosture(makeHandLandmarks('open'))).toBe('open');
    expect(classifyHandPosture(makeHandLandmarks('fist'))).toBe('fist');
    expect(classifyHandPosture(makeHandLandmarks('point'))).toBe('point');
  });

  it('steers via index fingertip without resetting heading on fist dash', () => {
    const sm = new GestureStateMachine();

    // Point index finger to the right (tipX = 0.8, tipY = 0.5)
    let res = sm.update({
      rawPosture: 'point',
      tipX: 0.8,
      tipY: 0.5,
      palmX: 0.6,
      palmY: 0.6,
      dt: 0.033,
    });
    res = sm.update({
      rawPosture: 'point',
      tipX: 0.8,
      tipY: 0.5,
      palmX: 0.6,
      palmY: 0.6,
      dt: 0.033,
    });
    expect(res.posture).toBe('point');
    expect(res.steerAngle).toBeCloseTo(0, 2);

    // Open hand briefly, then clench fist -> triggers dash while preserving heading!
    for (let i = 0; i < 4; i++) {
      res = sm.update({
        rawPosture: 'open',
        tipX: 0.52,
        tipY: 0.2,
        palmX: 0.6,
        palmY: 0.6,
        dt: 0.05,
      });
    }
    expect(res.pauseTriggered).toBe(false);

    // Transition to fist (finger tip naturally drops near palm)
    res = sm.update({
      rawPosture: 'fist',
      tipX: 0.5,
      tipY: 0.72,
      palmX: 0.5,
      palmY: 0.65,
      dt: 0.05,
    });
    res = sm.update({
      rawPosture: 'fist',
      tipX: 0.5,
      tipY: 0.72,
      palmX: 0.5,
      palmY: 0.65,
      dt: 0.05,
    });

    expect(res.posture).toBe('fist');
    expect(res.dashTriggered).toBe(true);
    expect(res.steerAngle).toBeCloseTo(0, 2);
  });

  it('triggers pause toggle when hand remains open continuously without flickering', () => {
    const sm = new GestureStateMachine();
    let pauseTriggers = 0;

    for (let i = 0; i < 60; i++) {
      const res = sm.update({
        rawPosture: 'open',
        tipX: 0.5,
        tipY: 0.3,
        palmX: 0.5,
        palmY: 0.5,
        dt: 0.05,
      });
      if (res.pauseTriggered) pauseTriggers++;
    }

    // 3.0 seconds continuous open palm triggers pause exactly once
    expect(pauseTriggers).toBe(1);
  });
});
