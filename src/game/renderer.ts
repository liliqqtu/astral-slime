import { GameEngine, WORLD_RADIUS } from './engine';
import { getSpeciesTier } from './species';
import type { CoreShape, Creature, FoodItem, InputState } from './types';

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  sides: number,
  rotation: number
): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rotation + (i * Math.PI * 2) / sides;
    const px = x + Math.cos(a) * radius;
    const py = y + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  innerR: number,
  points: number,
  rotation: number
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = rotation + (i * Math.PI) / points;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export class GameRenderer {
  private bgPattern: CanvasPattern | null = null;
  private bgReady = false;
  private ambientStars: Array<{ x: number; y: number; r: number; a: number }> = [];

  constructor() {
    this.initAmbientStars();
    this.loadBackdropTexture();
  }

  private initAmbientStars(): void {
    for (let i = 0; i < 240; i++) {
      const r = Math.sqrt(Math.random()) * (WORLD_RADIUS + 400);
      const t = Math.random() * Math.PI * 2;
      this.ambientStars.push({
        x: Math.cos(t) * r,
        y: Math.sin(t) * r,
        r: 1 + Math.random() * 2.4,
        a: 0.15 + Math.random() * 0.45,
      });
    }
  }

  private loadBackdropTexture(): void {
    const img = new Image();
    img.src = './assets/astral-bg.jpg';
    img.onload = () => {
      // Build a 2x2 mirrored tile so wrapping is 100% seamless
      const tileSize = 512;
      const tile = document.createElement('canvas');
      tile.width = tileSize * 2;
      tile.height = tileSize * 2;
      const tctx = tile.getContext('2d');
      if (!tctx) return;

      tctx.drawImage(img, 0, 0, tileSize, tileSize);

      tctx.save();
      tctx.translate(tileSize * 2, 0);
      tctx.scale(-1, 1);
      tctx.drawImage(img, 0, 0, tileSize, tileSize);
      tctx.restore();

      tctx.save();
      tctx.translate(0, tileSize * 2);
      tctx.scale(1, -1);
      tctx.drawImage(img, 0, 0, tileSize, tileSize);
      tctx.restore();

      tctx.save();
      tctx.translate(tileSize * 2, tileSize * 2);
      tctx.scale(-1, -1);
      tctx.drawImage(img, 0, 0, tileSize, tileSize);
      tctx.restore();

      this.bgPattern = tctx.createPattern(tile, 'repeat');
      this.bgReady = true;
    };
  }

  public render(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    input: InputState,
    width: number,
    height: number
  ): void {
    const t = engine.getWorldTime();
    ctx.save();

    // Base abyssal fill
    ctx.fillStyle = '#060a17';
    ctx.fillRect(0, 0, width, height);

    const shakeX =
      engine.camera.shake > 0.1 ? (Math.random() - 0.5) * engine.camera.shake : 0;
    const shakeY =
      engine.camera.shake > 0.1 ? (Math.random() - 0.5) * engine.camera.shake : 0;

    const zoom = engine.camera.zoom;
    const camX = engine.camera.x + shakeX;
    const camY = engine.camera.y + shakeY;

    // World space transform
    ctx.save();
    ctx.translate(width * 0.5, height * 0.5);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);

    const viewHalfW = (width * 0.5) / zoom + 160;
    const viewHalfH = (height * 0.5) / zoom + 160;
    const minX = camX - viewHalfW;
    const maxX = camX + viewHalfW;
    const minY = camY - viewHalfH;
    const maxY = camY + viewHalfH;

    // Seamless textured astral sea backdrop
    if (this.bgReady && this.bgPattern) {
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = this.bgPattern;
      ctx.fillRect(minX, minY, maxX - minX, maxY - minY);
      ctx.restore();
    }

    // Subtle sacred geometric grid lines
    this.drawWorldGrid(ctx, minX, maxX, minY, maxY);

    // Ambient twinkling stardust
    for (const s of this.ambientStars) {
      if (s.x < minX || s.x > maxX || s.y < minY || s.y > maxY) continue;
      ctx.fillStyle = `rgba(170, 235, 255, ${
        s.a * (0.7 + 0.3 * Math.sin(t * 2 + s.x * 0.01))
      })`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sanctuary landmark rings
    this.drawSanctuaryRings(ctx, engine, t, minX, maxX, minY, maxY);

    // Enclosed sanctuary boundary wall
    this.drawArenaBoundary(ctx, t);

    // Expanding wave pulses
    for (const wp of engine.wavePulses) {
      ctx.save();
      ctx.strokeStyle = wp.color;
      ctx.globalAlpha = Math.max(0, wp.alpha);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(wp.x, wp.y, wp.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Drifting geometric food motes
    for (const food of engine.foods) {
      if (food.x < minX || food.x > maxX || food.y < minY || food.y > maxY) continue;
      this.drawFood(ctx, food, t);
    }

    // Sort creatures smallest to largest so larger predators visually glide over prey
    const visibleCreatures = engine.creatures
      .filter(
        (c) =>
          c.x + c.radius * 2 >= minX &&
          c.x - c.radius * 2 <= maxX &&
          c.y + c.radius * 2 >= minY &&
          c.y - c.radius * 2 <= maxY
      )
      .sort((a, b) => a.level - b.level || a.radius - b.radius);

    for (const creature of visibleCreatures) {
      this.drawCreature(ctx, creature, engine.player, t);
    }

    // Player steering indicator arrow
    if (engine.phase === 'playing') {
      this.drawPlayerSteerGuide(ctx, engine.player, input, t);
    }

    // Burst particles
    for (const pt of engine.particles) {
      if (pt.x < minX || pt.x > maxX || pt.y < minY || pt.y > maxY) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.alpha);
      ctx.fillStyle = pt.color;
      if (pt.shape === 'diamond') {
        drawPolygon(ctx, pt.x, pt.y, pt.radius, 4, pt.life * 6);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Floating combat / XP popups
    for (const ft of engine.floatingTexts) {
      const progress = ft.life / ft.maxLife;
      const alpha = progress < 0.7 ? 1 : 1 - (progress - 0.7) / 0.3;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = `700 ${Math.round(15 * ft.scale)}px "Inter", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(4, 10, 22, 0.75)';
      ctx.fillText(ft.text, ft.x + 1.5, ft.y + 1.5);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore(); // end world transform

    // Screen-space danger edge vignette when predator is nearby
    if (engine.phase === 'playing' && engine.threatNearby) {
      const pulse = 0.14 + 0.08 * Math.sin(t * 7);
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        Math.min(width, height) * 0.35,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.65
      );
      grad.addColorStop(0, 'rgba(255, 65, 108, 0)');
      grad.addColorStop(1, `rgba(255, 58, 104, ${pulse})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }

    // Minimap in bottom-right during play/pause
    if (engine.phase === 'playing' || engine.phase === 'paused') {
      this.drawMinimap(ctx, engine, width, height);
    }

    ctx.restore();
  }

  private drawWorldGrid(
    ctx: CanvasRenderingContext2D,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
  ): void {
    const step = 280;
    const startX = Math.floor(minX / step) * step;
    const startY = Math.floor(minY / step) * step;

    ctx.save();
    ctx.strokeStyle = 'rgba(84, 194, 232, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = startX; x <= maxX; x += step) {
      ctx.moveTo(x, minY);
      ctx.lineTo(x, maxY);
    }
    for (let y = startY; y <= maxY; y += step) {
      ctx.moveTo(minX, y);
      ctx.lineTo(maxX, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawSanctuaryRings(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    t: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
  ): void {
    for (const ring of engine.sanctuaryRings) {
      if (
        ring.x + ring.radius < minX ||
        ring.x - ring.radius > maxX ||
        ring.y + ring.radius < minY ||
        ring.y - ring.radius > maxY
      ) {
        continue;
      }
      ctx.save();
      ctx.globalAlpha = 0.22 + 0.06 * Math.sin(ring.phase);
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 2;
      ctx.setLineDash([16, 14]);
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.radius, t * ring.spin, t * ring.spin + Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.globalAlpha = 0.1;
      drawPolygon(ctx, ring.x, ring.y, ring.radius * 0.62, 6, -t * ring.spin * 0.7);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawArenaBoundary(ctx: CanvasRenderingContext2D, t: number): void {
    ctx.save();

    // Outer void ring outside enclosed zone
    ctx.beginPath();
    ctx.arc(0, 0, WORLD_RADIUS + 1800, 0, Math.PI * 2);
    ctx.arc(0, 0, WORLD_RADIUS, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(2, 4, 12, 0.76)';
    ctx.fill();

    // Glowing arcane barrier
    ctx.shadowColor = '#38f2d8';
    ctx.shadowBlur = 24;
    ctx.strokeStyle = 'rgba(92, 244, 232, 0.78)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, WORLD_RADIUS, 0, Math.PI * 2);
    ctx.stroke();

    // Outer dashed rune ring
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.42)';
    ctx.lineWidth = 2;
    ctx.setLineDash([28, 22]);
    ctx.beginPath();
    ctx.arc(0, 0, WORLD_RADIUS + 18, t * 0.03, t * 0.03 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.restore();
  }

  private drawFood(
    ctx: CanvasRenderingContext2D,
    food: FoodItem,
    t: number
  ): void {
    const pulse = 1 + 0.12 * Math.sin(t * 4.2 + food.driftPhase);
    const r = food.radius * pulse;

    ctx.save();
    if (food.edibleDelay > 0) {
      ctx.globalAlpha = 0.65;
    }
    // Soft glow halo
    const grad = ctx.createRadialGradient(food.x, food.y, 0, food.x, food.y, r * 2.6);
    grad.addColorStop(0, food.color);
    grad.addColorStop(0.38, `${food.color}55`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(food.x, food.y, r * 2.6, 0, Math.PI * 2);
    ctx.fill();

    // Crisp geometric shard
    ctx.fillStyle = food.kind === 'nectar' ? '#fff4b8' : food.color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = food.kind === 'nectar' ? 1.8 : 1;

    if (food.kind === 'nectar') {
      drawStar(ctx, food.x, food.y, r * 1.15, r * 0.48, 4, food.rotation);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(food.x, food.y, r * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else if (food.shape === 'triangle') {
      drawPolygon(ctx, food.x, food.y, r * 1.1, 3, food.rotation);
      ctx.fill();
      if (food.kind === 'bloom') ctx.stroke();
    } else if (food.shape === 'diamond') {
      drawPolygon(ctx, food.x, food.y, r * 1.08, 4, food.rotation);
      ctx.fill();
      if (food.kind === 'bloom') ctx.stroke();
    } else {
      drawPolygon(ctx, food.x, food.y, r, 6, food.rotation);
      ctx.fill();
      if (food.kind === 'bloom') ctx.stroke();
    }
    ctx.restore();
  }

  private drawCreature(
    ctx: CanvasRenderingContext2D,
    c: Creature,
    player: Creature,
    t: number
  ): void {
    const tier = getSpeciesTier(c.level);
    const pal = tier.palette;

    ctx.save();

    // Motion trail
    if (c.trail.length > 1) {
      for (let i = 1; i < c.trail.length; i++) {
        const pt = c.trail[i];
        const frac = 1 - i / c.trail.length;
        ctx.fillStyle = pal.glow;
        ctx.globalAlpha = frac * (c.dashTimer > 0 ? 0.25 : 0.09);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, c.radius * 0.72 * frac, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Spawn protection shimmer ring
    if (c.spawnProtection > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(155, 250, 255, 0.7)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius + 10, t * 3, t * 3 + Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Predator / Prey tactical ring relative to player
    if (!c.isPlayer) {
      if (c.level > player.level) {
        ctx.strokeStyle = 'rgba(255, 86, 120, 0.42)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.radius + 6, 0, Math.PI * 2);
        ctx.stroke();
      } else if (c.level < player.level) {
        ctx.strokeStyle = 'rgba(84, 247, 212, 0.28)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 6]);
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.radius + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Aurora tentacles for Lv.3+
    if (c.level >= 3) {
      const tentacleCount = c.level >= 6 ? 5 : 3;
      ctx.strokeStyle = pal.rim;
      ctx.lineWidth = Math.max(2, c.radius * 0.08);
      ctx.lineCap = 'round';
      for (let k = 0; k < tentacleCount; k++) {
        const offset = ((k - (tentacleCount - 1) / 2) * 0.36);
        const baseA = c.angle + Math.PI + offset;
        const sx = c.x + Math.cos(baseA) * c.radius * 0.84;
        const sy = c.y + Math.sin(baseA) * c.radius * 0.84;
        const wave = Math.sin(c.wobblePhase * 1.4 + k * 1.5) * 0.35;
        const len = c.radius * (0.65 + (c.dashTimer > 0 ? 0.35 : 0));
        const mx = sx + Math.cos(baseA + wave * 0.5) * len * 0.55;
        const my = sy + Math.sin(baseA + wave * 0.5) * len * 0.55;
        const ex = sx + Math.cos(baseA - wave) * len;
        const ey = sy + Math.sin(baseA - wave) * len;
        ctx.globalAlpha = 0.42;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Squishy wobbly jelly membrane
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.angle);

    const stretch = 1 + c.squash * 0.28 + (c.dashTimer > 0 ? 0.16 : 0);
    const squeeze = 1 / Math.sqrt(stretch);
    ctx.scale(stretch, squeeze);

    const verts = 24;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < verts; i++) {
      const theta = (i * Math.PI * 2) / verts;
      const wobble =
        Math.sin(theta * 3 + c.wobblePhase) * 0.055 +
        Math.cos(theta * 5 - c.wobblePhase * 0.8) * 0.032;
      const r = c.radius * (1 + wobble + c.eatFlash * 0.07);
      pts.push({ x: Math.cos(theta) * r, y: Math.sin(theta) * r });
    }

    ctx.beginPath();
    const firstMidX = (pts[verts - 1].x + pts[0].x) * 0.5;
    const firstMidY = (pts[verts - 1].y + pts[0].y) * 0.5;
    ctx.moveTo(firstMidX, firstMidY);
    for (let i = 0; i < verts; i++) {
      const next = pts[(i + 1) % verts];
      const midX = (pts[i].x + next.x) * 0.5;
      const midY = (pts[i].y + next.y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
    }
    ctx.closePath();

    const bodyGrad = ctx.createRadialGradient(
      c.radius * 0.18,
      -c.radius * 0.16,
      c.radius * 0.1,
      0,
      0,
      c.radius * 1.08
    );
    bodyGrad.addColorStop(0, pal.bodyInner);
    bodyGrad.addColorStop(0.7, pal.bodyOuter);
    bodyGrad.addColorStop(1, `${pal.glow}66`);

    ctx.shadowColor = pal.glow;
    ctx.shadowBlur = c.isPlayer ? 22 : 14;
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = c.eatFlash > 0.2 ? '#ffffff' : pal.rim;
    ctx.lineWidth = c.isPlayer ? 2.6 : 1.8;
    ctx.stroke();

    // Inner geometric prism core
    this.drawGeometricCore(
      ctx,
      tier.coreShape,
      c.radius * 0.44,
      pal.core,
      pal.glow,
      t * (c.isPlayer ? 1.15 : 0.85) + c.id
    );

    // Glossy gel highlight arc
    ctx.beginPath();
    ctx.arc(0, 0, c.radius * 0.72, -Math.PI * 0.78, -Math.PI * 0.28);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = Math.max(1.8, c.radius * 0.08);
    ctx.lineCap = 'round';
    ctx.stroke();

    // Expressive eyes facing forward (+x in rotated space)
    this.drawEyes(ctx, c, player);

    ctx.restore(); // end creature rotation/scale

    // Orbiting shards for Lv.5+
    if (c.level >= 5) {
      const shardCount = c.level === 5 ? 3 : c.level === 6 ? 4 : 6;
      for (let i = 0; i < shardCount; i++) {
        const a = t * 1.6 + (i * Math.PI * 2) / shardCount;
        const orbitR = c.radius * 1.24;
        const sx = c.x + Math.cos(a) * orbitR;
        const sy = c.y + Math.sin(a) * orbitR;
        ctx.fillStyle = pal.rim;
        drawPolygon(ctx, sx, sy, Math.max(3.5, c.radius * 0.09), 4, a);
        ctx.fill();
      }
    }

    // Level-up expanding ring
    if (c.levelUpFlash > 0.02) {
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = c.levelUpFlash;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(
        c.x,
        c.y,
        c.radius * (1 + (1 - c.levelUpFlash) * 1.2),
        0,
        Math.PI * 2
      );
      ctx.stroke();
      ctx.restore();
    }

    // Minimal clean label above creature
    const label = c.isPlayer
      ? `Lv.${c.level}${c.ascension > 0 ? ` ★${c.ascension}` : ''}`
      : `Lv.${c.level}`;
    ctx.font = `700 ${c.isPlayer ? 13 : 11}px "Inter", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = 'center';
    const labelY = c.y - c.radius - 12;
    ctx.fillStyle = 'rgba(4, 10, 24, 0.72)';
    const w = ctx.measureText(label).width + 12;
    ctx.beginPath();
    ctx.roundRect(c.x - w * 0.5, labelY - 11, w, 16, 8);
    ctx.fill();
    ctx.fillStyle = c.isPlayer
      ? '#ffffff'
      : c.level > player.level
      ? '#ff8ea8'
      : c.level < player.level
      ? '#7bf7d9'
      : '#cbd5e1';
    ctx.fillText(label, c.x, labelY + 1);

    ctx.restore();
  }

  private drawGeometricCore(
    ctx: CanvasRenderingContext2D,
    shape: CoreShape,
    radius: number,
    coreColor: string,
    glowColor: string,
    rot: number
  ): void {
    ctx.save();
    ctx.strokeStyle = coreColor;
    ctx.fillStyle = `${glowColor}55`;
    ctx.lineWidth = Math.max(1.6, radius * 0.14);

    if (shape === 'triangle') {
      drawPolygon(ctx, 0, 0, radius, 3, rot);
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'diamond') {
      drawPolygon(ctx, 0, 0, radius, 4, rot);
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'pentagon') {
      drawPolygon(ctx, 0, 0, radius, 5, rot);
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'star') {
      drawStar(ctx, 0, 0, radius * 1.08, radius * 0.45, 4, rot);
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'hexagon') {
      drawPolygon(ctx, 0, 0, radius, 6, rot);
      ctx.fill();
      ctx.stroke();
      drawPolygon(ctx, 0, 0, radius * 0.52, 3, -rot * 1.5);
      ctx.stroke();
    } else if (shape === 'octagon') {
      drawPolygon(ctx, 0, 0, radius, 8, rot);
      ctx.fill();
      ctx.stroke();
      drawPolygon(ctx, 0, 0, radius * 0.68, 4, -rot * 1.4);
      ctx.stroke();
    } else {
      // Mandala core for Lv.7
      drawStar(ctx, 0, 0, radius * 1.08, radius * 0.58, 6, rot);
      ctx.fill();
      ctx.stroke();
      drawPolygon(ctx, 0, 0, radius * 0.72, 8, -rot * 1.3);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
    ctx.restore();
  }

  private drawEyes(
    ctx: CanvasRenderingContext2D,
    c: Creature,
    player: Creature
  ): void {
    const eyeForward = c.radius * 0.42;
    const eyeSpread = c.radius * 0.28;
    const eyeR = Math.max(2.6, c.radius * 0.14);
    const blinking = c.blinkTimer < 0;

    for (const sign of [-1, 1]) {
      const ex = eyeForward;
      const ey = sign * eyeSpread;
      if (blinking) {
        ctx.strokeStyle = '#081226';
        ctx.lineWidth = Math.max(1.5, eyeR * 0.45);
        ctx.beginPath();
        ctx.moveTo(ex - eyeR * 0.7, ey);
        ctx.lineTo(ex + eyeR * 0.7, ey);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
        ctx.fill();

        const pupilColor =
          !c.isPlayer && c.level > player.level ? '#3b0722' : '#091428';
        ctx.fillStyle = pupilColor;
        ctx.beginPath();
        ctx.arc(ex + eyeR * 0.25, ey, eyeR * 0.55, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex + eyeR * 0.42, ey - eyeR * 0.22, eyeR * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawPlayerSteerGuide(
    ctx: CanvasRenderingContext2D,
    player: Creature,
    input: InputState,
    t: number
  ): void {
    const angle = input.steerAngle ?? player.angle;
    const dist = player.radius + 20 + Math.sin(t * 5) * 2.5;
    const tipX = player.x + Math.cos(angle) * (dist + 12);
    const tipY = player.y + Math.sin(angle) * (dist + 12);

    ctx.save();
    ctx.strokeStyle =
      input.steerSource === 'camera'
        ? 'rgba(95, 251, 241, 0.85)'
        : 'rgba(190, 232, 255, 0.65)';
    ctx.fillStyle =
      input.steerSource === 'camera'
        ? 'rgba(95, 251, 241, 0.9)'
        : 'rgba(210, 242, 255, 0.75)';
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.arc(player.x, player.y, player.radius + 11, angle - 0.35, angle + 0.35);
    ctx.stroke();

    ctx.translate(tipX, tipY);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-4, -5);
    ctx.lineTo(-2, 0);
    ctx.lineTo(-4, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    width: number,
    height: number
  ): void {
    const mapRadius = Math.min(68, Math.max(52, Math.min(width, height) * 0.085));
    const cx = width - mapRadius - 18;
    const cy = height - mapRadius - 18;
    const scale = mapRadius / WORLD_RADIUS;

    ctx.save();
    // Radar backdrop
    ctx.beginPath();
    ctx.arc(cx, cy, mapRadius + 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(7, 13, 30, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(95, 251, 241, 0.38)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, mapRadius, 0, Math.PI * 2);
    ctx.clip();

    // Sanctuary rings on radar
    ctx.strokeStyle = 'rgba(110, 205, 255, 0.16)';
    ctx.lineWidth = 1;
    for (const r of engine.sanctuaryRings) {
      ctx.beginPath();
      ctx.arc(cx + r.x * scale, cy + r.y * scale, r.radius * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rare nectar food dots
    for (const f of engine.foods) {
      if (f.kind !== 'nectar') continue;
      ctx.fillStyle = '#ffd86b';
      ctx.fillRect(cx + f.x * scale - 1.5, cy + f.y * scale - 1.5, 3, 3);
    }

    // Creatures
    for (const c of engine.creatures) {
      if (c.isPlayer) continue;
      const mx = cx + c.x * scale;
      const my = cy + c.y * scale;
      if (c.level > engine.player.level) {
        ctx.fillStyle = '#ff5b82';
        ctx.beginPath();
        ctx.arc(mx, my, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (c.level < engine.player.level) {
        ctx.fillStyle = 'rgba(95, 251, 241, 0.6)';
        ctx.beginPath();
        ctx.arc(mx, my, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Player dot & heading
    const px = cx + engine.player.x * scale;
    const py = cy + engine.player.y * scale;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5ffbf1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.restore();
  }
}
