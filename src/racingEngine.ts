import { racingAudio } from './racingAudio';

export type RacingMode = 'TITLE' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export interface HudSnapshot {
  speedKmh: number;
  score: number;
  distanceM: number;
  coins: number;
  nearMisses: number;
  bestScore: number;
  isNewBest: boolean;
}

export interface RacingInputs {
  left: boolean;
  right: boolean;
  accel: boolean;
  brake: boolean;
}

interface TrafficCar {
  id: number;
  lane: number; // 0, 1, 2
  x: number; // -1.35 to 1.35 (lane centers: -0.66, 0, 0.66)
  z: number; // 0 (camera/player) to 1 (horizon)
  speed: number; // world speed units
  kind: 'coupe' | 'sedan' | 'suv' | 'van';
  bodyColor: string;
  accentColor: string;
  nearMissAwarded: boolean;
}

interface CoinItem {
  id: number;
  x: number;
  z: number;
  spinOffset: number;
  collected: boolean;
}

interface SceneryProp {
  side: -1 | 1;
  offset: number; // lateral multiplier outside road edge
  z: number;
  kind: 'tree' | 'lamp' | 'building' | 'sign';
  scale: number;
  hueVariant: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  text: string;
  color: string;
}

interface Star {
  x: number;
  y: number;
  r: number;
  phase: number;
}

const LANE_CENTERS = [-0.66, 0, 0.66];
const BEST_SCORE_KEY = 'velvet_drift_best_score_v1';

const TRAFFIC_PALETTES = [
  { body: '#4A1D4F', accent: '#FF4D8D' }, // deep plum-violet
  { body: '#6D1432', accent: '#FF6B6B' }, // rich burgundy
  { body: '#273452', accent: '#38BDF8' }, // midnight sapphire
  { body: '#1F3A3D', accent: '#2DD4BF' }, // dark emerald slate
  { body: '#3B2F4A', accent: '#C084FC' }, // charcoal violet
];

function readStoredBest(): number {
  try {
    const val = Number.parseInt(window.localStorage.getItem(BEST_SCORE_KEY) || '0', 10);
    return Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

function writeStoredBest(score: number): void {
  try {
    window.localStorage.setItem(BEST_SCORE_KEY, String(Math.floor(score)));
  } catch {
    // ignore storage failures
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class VelvetDriftEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onHud: (hud: HudSnapshot) => void;
  private onModeChange: (mode: RacingMode, hud: HudSnapshot) => void;

  private rafId: number | null = null;
  private lastTs = 0;
  private hudAccum = 0;

  private width = 1280;
  private height = 720;
  private dpr = 1;

  public mode: RacingMode = 'TITLE';
  public inputs: RacingInputs = { left: false, right: false, accel: false, brake: false };

  // Road & vehicle state
  private playerX = 0; // normalized road coords (-1 to +1 inside road curbs)
  private playerVelX = 0;
  private steerAngle = 0; // visual lean & front wheel peek
  private roadScroll = 0;
  private curvePhase = 0;
  private roadCurve = 0;
  private wheelSpin = 0;

  private speedKmh = 110; // current visual & physics speed
  private distanceM = 0;
  private score = 0;
  private coinCount = 0;
  private nearMisses = 0;
  private bestScore = readStoredBest();
  private runStartBest = this.bestScore;
  private isNewBest = false;

  private traffic: TrafficCar[] = [];
  private coins: CoinItem[] = [];
  private props: SceneryProp[] = [];
  private particles: Particle[] = [];
  private popups: FloatingText[] = [];
  private stars: Star[] = [];
  private nextEntityId = 1;

  private trafficSpawnTimer = 0.7;
  private coinSpawnTimer = 0.9;
  private hitstopTimer = 0;
  private shakeMag = 0;
  private crashDelay = 0;
  private crashing = false;
  private timeElapsed = 0;

  constructor(
    canvas: HTMLCanvasElement,
    onHud: (hud: HudSnapshot) => void,
    onModeChange: (mode: RacingMode, hud: HudSnapshot) => void
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D context unavailable');
    this.ctx = context;
    this.onHud = onHud;
    this.onModeChange = onModeChange;

    this.initStars();
    this.initScenery();
    this.resize();
    this.emitHud();
  }

  private initStars(): void {
    this.stars = [];
    for (let i = 0; i < 42; i++) {
      this.stars.push({
        x: Math.random(),
        y: Math.random() * 0.42,
        r: 0.7 + Math.random() * 1.4,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private initScenery(): void {
    this.props = [];
    const totalPairs = 18;
    for (let i = 0; i < totalPairs; i++) {
      const z = (i + 0.3) / totalPairs;
      ([-1, 1] as const).forEach((side) => {
        // Streetlights evenly spaced along highway
        if (i % 3 === 0) {
          this.props.push({
            side,
            offset: 1.24,
            z,
            kind: 'lamp',
            scale: 1,
            hueVariant: i % 2,
          });
        } else {
          this.props.push({
            side,
            offset: 1.42 + Math.random() * 0.55,
            z,
            kind: 'tree',
            scale: 0.85 + Math.random() * 0.5,
            hueVariant: i % 3,
          });
        }
        // Distant city buildings further from road
        if (i % 2 === 0) {
          this.props.push({
            side,
            offset: 2.35 + Math.random() * 1.55,
            z,
            kind: 'building',
            scale: 0.9 + Math.random() * 1.25,
            hueVariant: Math.floor(Math.random() * 4),
          });
        }
      });
    }
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(320, rect.width || window.innerWidth);
    this.height = Math.max(360, rect.height || window.innerHeight);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  public startLoop(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    const tick = (ts: number) => {
      const rawDt = (ts - this.lastTs) / 1000;
      this.lastTs = ts;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      this.update(dt);
      this.render();
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  public stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    racingAudio.setEngineActive(false);
  }

  public startGame(): void {
    this.playerX = 0;
    this.playerVelX = 0;
    this.steerAngle = 0;
    this.speedKmh = 98;
    this.distanceM = 0;
    this.score = 0;
    this.coinCount = 0;
    this.nearMisses = 0;
    this.runStartBest = readStoredBest();
    this.bestScore = this.runStartBest;
    this.isNewBest = false;

    this.traffic = [];
    this.coins = [];
    this.particles = [];
    this.popups = [];
    this.trafficSpawnTimer = 0.65;
    this.coinSpawnTimer = 0.85;
    this.hitstopTimer = 0;
    this.shakeMag = 0;
    this.crashDelay = 0;
    this.crashing = false;
    this.inputs = { left: false, right: false, accel: false, brake: false };

    // Seed an inviting coin arc ahead on start
    for (let i = 0; i < 3; i++) {
      this.coins.push({
        id: this.nextEntityId++,
        x: LANE_CENTERS[1],
        z: 0.58 + i * 0.11,
        spinOffset: i * 0.8,
        collected: false,
      });
    }

    this.mode = 'PLAYING';
    racingAudio.setEngineActive(true);
    this.emitHud();
    this.onModeChange('PLAYING', this.getSnapshot());
  }

  public pauseGame(): void {
    if (this.mode !== 'PLAYING' || this.crashing) return;
    this.mode = 'PAUSED';
    racingAudio.setEngineActive(false);
    this.inputs = { left: false, right: false, accel: false, brake: false };
    this.onModeChange('PAUSED', this.getSnapshot());
  }

  public resumeGame(): void {
    if (this.mode !== 'PAUSED') return;
    this.mode = 'PLAYING';
    racingAudio.setEngineActive(true);
    this.onModeChange('PLAYING', this.getSnapshot());
  }

  public returnToTitle(): void {
    this.mode = 'TITLE';
    this.crashing = false;
    this.traffic = [];
    this.coins = [];
    this.particles = [];
    this.popups = [];
    this.inputs = { left: false, right: false, accel: false, brake: false };
    this.playerX = 0;
    this.steerAngle = 0;
    racingAudio.setEngineActive(false);
    this.onModeChange('TITLE', this.getSnapshot());
  }

  public clearInputs(): void {
    this.inputs.left = false;
    this.inputs.right = false;
    this.inputs.accel = false;
    this.inputs.brake = false;
  }

  public getSnapshot(): HudSnapshot {
    return {
      speedKmh: Math.round(this.speedKmh),
      score: Math.floor(this.score),
      distanceM: Math.floor(this.distanceM),
      coins: this.coinCount,
      nearMisses: this.nearMisses,
      bestScore: Math.floor(this.bestScore),
      isNewBest: this.isNewBest,
    };
  }

  private emitHud(): void {
    this.onHud(this.getSnapshot());
  }

  private spawnTrafficWave(): void {
    const difficulty = Math.min(1, this.distanceM / 2800);
    const twoCarChance = 0.25 + difficulty * 0.45;
    const count = Math.random() < twoCarChance ? 2 : 1;

    const lanes = [0, 1, 2];
    // Shuffle lanes so gap is always left open
    for (let i = lanes.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [lanes[i], lanes[j]] = [lanes[j], lanes[i]];
    }

    const chosen = lanes.slice(0, count);
    const kinds: TrafficCar['kind'][] = ['coupe', 'sedan', 'suv', 'van'];

    chosen.forEach((lane, idx) => {
      const pal = TRAFFIC_PALETTES[Math.floor(Math.random() * TRAFFIC_PALETTES.length)];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      // Slight z stagger on doubles so player can weave through smoothly
      const zStart = 1.04 + idx * (0.09 + Math.random() * 0.08);
      const speedBase = 0.28 + Math.random() * 0.14 + difficulty * 0.08;
      this.traffic.push({
        id: this.nextEntityId++,
        lane,
        x: LANE_CENTERS[lane],
        z: zStart,
        speed: speedBase,
        kind,
        bodyColor: pal.body,
        accentColor: pal.accent,
        nearMissAwarded: false,
      });
    });
  }

  private spawnCoins(): void {
    const lane = Math.floor(Math.random() * 3);
    const count = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < count; i++) {
      this.coins.push({
        id: this.nextEntityId++,
        x: LANE_CENTERS[lane],
        z: 1.04 + i * 0.085,
        spinOffset: i * 0.65,
        collected: false,
      });
    }
  }

  private spawnBurst(x: number, y: number, color: string, count: number, speed = 220): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const mag = speed * (0.35 + Math.random() * 0.9);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * mag,
        vy: Math.sin(angle) * mag - 40,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.45,
        size: 2.5 + Math.random() * 4.2,
        color,
      });
    }
  }

  private spawnPopup(x: number, y: number, text: string, color: string): void {
    this.popups.push({
      x,
      y,
      vy: -62,
      life: 0,
      maxLife: 0.9,
      text,
      color,
    });
  }

  private project(worldX: number, z: number): { sx: number; sy: number; scale: number } {
    const horizonY = this.height * 0.41;
    const roadBottomY = this.height * 1.02;
    const roadSpanY = roadBottomY - horizonY;

    // Perspective projection mapping z ∈ (0..1] where 0 is player camera and 1 is horizon
    const depth = Math.max(0.06, 1 - z * 0.91);
    const persp = Math.pow(depth, 2.35);
    const sy = horizonY + roadSpanY * persp;

    const halfWidthBase = Math.min(this.width * 0.56, this.height * 0.88);
    const curveOffset = this.roadCurve * (1 - persp) * (1 - persp) * this.width * 0.22;
    const centerX = this.width * 0.5 + curveOffset - this.playerX * halfWidthBase * 0.14 * persp;

    const scale = Math.max(0.04, persp);
    const sx = centerX + worldX * halfWidthBase * scale;

    return { sx, sy, scale };
  }

  private update(dt: number): void {
    this.timeElapsed += dt;

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.shakeMag = Math.max(0, this.shakeMag - dt * 18);
      return;
    }

    if (this.mode === 'PAUSED') return;

    // Subtle camera shake decay
    this.shakeMag = Math.max(0, this.shakeMag - dt * 28);

    // Update particles & popups even during brief crash slow-mo
    this.particles = this.particles.filter((p) => {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 280 * dt;
      return p.life < p.maxLife;
    });

    this.popups = this.popups.filter((f) => {
      f.life += dt;
      f.y += f.vy * dt;
      return f.life < f.maxLife;
    });

    if (this.crashing) {
      this.crashDelay -= dt;
      this.speedKmh = Math.max(0, this.speedKmh - dt * 190);
      this.roadScroll += (this.speedKmh / 140) * dt * 1.4;
      if (this.crashDelay <= 0) {
        this.crashing = false;
        this.mode = 'GAME_OVER';
        this.emitHud();
        this.onModeChange('GAME_OVER', this.getSnapshot());
      }
      return;
    }

    if (this.mode === 'TITLE') {
      // Gentle scenic auto-cruise on title screen
      const cruise = 112;
      this.speedKmh += (cruise - this.speedKmh) * dt * 2;
      const worldMove = (this.speedKmh / 120) * dt * 0.55;
      this.roadScroll += worldMove * 5.2;
      this.wheelSpin += worldMove * 18;
      this.curvePhase += dt * 0.42;
      this.roadCurve = Math.sin(this.curvePhase) * 0.55;
      this.playerX = Math.sin(this.timeElapsed * 0.55) * 0.12;
      this.steerAngle = Math.cos(this.timeElapsed * 0.55) * 0.18;
      this.updateScenery(worldMove);
      return;
    }

    if (this.mode === 'GAME_OVER') {
      this.speedKmh = Math.max(0, this.speedKmh - dt * 95);
      return;
    }

    // Active gameplay physics
    const difficulty = Math.min(1, this.distanceM / 3000);
    const cruiseFloor = 96 + difficulty * 68;
    const maxSpeed = 235 + difficulty * 55;

    if (this.inputs.accel) {
      this.speedKmh += (118 + difficulty * 30) * dt;
    } else if (this.inputs.brake) {
      this.speedKmh -= 220 * dt;
    } else {
      // Gentle pull toward rising progressive cruise speed
      this.speedKmh += (cruiseFloor - this.speedKmh) * Math.min(1, dt * 1.35);
    }

    // Slight drag when scraping outer rumble curb
    const onCurb = Math.abs(this.playerX) > 0.88;
    if (onCurb) {
      this.speedKmh -= 35 * dt;
      this.shakeMag = Math.max(this.shakeMag, 2.5);
    }

    this.speedKmh = clamp(this.speedKmh, 48, maxSpeed);

    // Steering response scales nicely with velocity
    const steerDir = (this.inputs.right ? 1 : 0) - (this.inputs.left ? 1 : 0);
    const steerResponsiveness = 1.9 + (this.speedKmh / maxSpeed) * 0.5;
    if (steerDir !== 0) {
      this.playerVelX += steerDir * steerResponsiveness * 5.8 * dt;
    } else {
      this.playerVelX *= Math.pow(0.0025, dt);
    }
    this.playerVelX = clamp(this.playerVelX, -1.95, 1.95);
    this.playerX += this.playerVelX * dt;
    this.playerX = clamp(this.playerX, -0.94, 0.94);

    // Smooth visual body tilt & steering wheel peek
    const targetSteer = steerDir !== 0 ? steerDir : this.playerVelX * 0.35;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 10);

    // Road motion & gentle curves
    const worldSpeed = this.speedKmh / 145; // normalized speed factor
    const distDelta = this.speedKmh * 0.27778 * dt * 1.35;
    this.distanceM += distDelta;
    this.score += distDelta * 0.9;
    this.roadScroll += worldSpeed * dt * 3.8;
    this.wheelSpin += worldSpeed * dt * 14;

    this.curvePhase += dt * (0.28 + worldSpeed * 0.14);
    this.roadCurve = Math.sin(this.curvePhase) * 0.62 + Math.sin(this.curvePhase * 0.43) * 0.28;

    this.updateScenery(worldSpeed * dt * 0.62);

    // Spawners
    this.trafficSpawnTimer -= dt;
    if (this.trafficSpawnTimer <= 0) {
      this.spawnTrafficWave();
      const baseInterval = 1.45 - difficulty * 0.52;
      this.trafficSpawnTimer = Math.max(0.66, baseInterval + (Math.random() * 0.45 - 0.15));
    }

    this.coinSpawnTimer -= dt;
    if (this.coinSpawnTimer <= 0) {
      this.spawnCoins();
      this.coinSpawnTimer = 2.0 + Math.random() * 1.3;
    }

    // Update coins & pickup detection
    const playerZ = 0.085;
    for (const coin of this.coins) {
      if (coin.collected) continue;
      coin.z -= worldSpeed * dt * 0.68;

      if (Math.abs(coin.z - playerZ) < 0.075 && Math.abs(coin.x - this.playerX) < 0.29) {
        coin.collected = true;
        this.coinCount += 1;
        this.score += 25;
        racingAudio.playCoin();
        const pos = this.project(coin.x, coin.z);
        this.spawnBurst(pos.sx, pos.sy - 26 * pos.scale, '#FBBF24', 12, 180);
        this.spawnPopup(pos.sx, pos.sy - 46 * pos.scale, '+25', '#FDE047');
      }
    }
    this.coins = this.coins.filter((c) => !c.collected && c.z > -0.05);

    // Update AI traffic, near misses, and collisions
    for (const car of this.traffic) {
      const relativeSpeed = Math.max(0.18, worldSpeed * 0.66 - car.speed * 0.42);
      car.z -= relativeSpeed * dt;

      // Near-miss bonus when cleanly overtaking right beside a car
      if (!car.nearMissAwarded && car.z < playerZ - 0.015 && car.z > -0.06) {
        if (Math.abs(car.x - this.playerX) < 0.58 && Math.abs(car.x - this.playerX) >= 0.30) {
          car.nearMissAwarded = true;
          this.nearMisses += 1;
          this.score += 50;
          racingAudio.playNearMiss();
          const pos = this.project(this.playerX, playerZ);
          this.spawnPopup(pos.sx, pos.sy - 115, 'CLOSE +50', '#38BDF8');
        }
      }

      // Collision hitbox (forgiving inner bounds for crisp fairness)
      if (car.z > playerZ - 0.048 && car.z < playerZ + 0.056) {
        const hitHalfWidth = car.kind === 'van' || car.kind === 'suv' ? 0.32 : 0.29;
        if (Math.abs(car.x - this.playerX) < hitHalfWidth) {
          this.triggerCrash(car);
          break;
        }
      }
    }
    this.traffic = this.traffic.filter((c) => c.z > -0.14);

    // Best score tracking
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      this.isNewBest = this.bestScore > this.runStartBest;
      writeStoredBest(this.bestScore);
    }

    // Engine audio modulation
    racingAudio.updateEngine(this.speedKmh, this.inputs.accel, this.inputs.brake);

    // Throttled HUD updates to avoid excessive React re-renders
    this.hudAccum += dt;
    if (this.hudAccum >= 0.065) {
      this.hudAccum = 0;
      this.emitHud();
    }
  }

  private updateScenery(deltaZ: number): void {
    for (const p of this.props) {
      p.z -= deltaZ;
      if (p.z <= 0.01) {
        p.z += 1.0;
        if (p.kind === 'tree') {
          p.offset = 1.4 + Math.random() * 0.6;
          p.scale = 0.8 + Math.random() * 0.55;
        } else if (p.kind === 'building') {
          p.offset = 2.35 + Math.random() * 1.5;
          p.scale = 0.9 + Math.random() * 1.3;
        }
      }
    }
  }

  private triggerCrash(car: TrafficCar): void {
    this.crashing = true;
    this.crashDelay = 0.72;
    this.hitstopTimer = 0.065;
    this.shakeMag = 18;
    racingAudio.playCrash();

    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      this.isNewBest = this.bestScore > this.runStartBest;
      writeStoredBest(this.bestScore);
    }

    const pos = this.project((this.playerX + car.x) * 0.5, 0.085);
    this.spawnBurst(pos.sx, pos.sy - 30, '#FF2E7E', 22, 300);
    this.spawnBurst(pos.sx, pos.sy - 30, '#FBBF24', 18, 260);
    this.spawnBurst(pos.sx, pos.sy - 30, '#D8B4FE', 14, 210);
    this.emitHud();
  }

  private render(): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    ctx.save();

    // Camera shake offset
    if (this.shakeMag > 0.2) {
      const ox = (Math.random() * 2 - 1) * this.shakeMag;
      const oy = (Math.random() * 2 - 1) * this.shakeMag * 0.7;
      ctx.translate(ox, oy);
    }

    this.drawSkyAndBackdrop(ctx, w, h);
    this.drawRoadSurface(ctx, w, h);

    // Draw scenery, coins, and traffic sorted back-to-front by z (largest z first)
    type RenderItem =
      | { kind: 'prop'; z: number; prop: SceneryProp }
      | { kind: 'coin'; z: number; coin: CoinItem }
      | { kind: 'car'; z: number; car: TrafficCar };

    const items: RenderItem[] = [];
    for (const p of this.props) {
      if (p.z > 0.02 && p.z < 1.02) items.push({ kind: 'prop', z: p.z, prop: p });
    }
    for (const c of this.coins) {
      if (!c.collected && c.z > 0.02 && c.z < 1.02) items.push({ kind: 'coin', z: c.z, coin: c });
    }
    for (const t of this.traffic) {
      if (t.z > 0.01 && t.z < 1.04) items.push({ kind: 'car', z: t.z, car: t });
    }

    items.sort((a, b) => b.z - a.z);

    for (const item of items) {
      if (item.kind === 'prop') this.drawProp(ctx, item.prop);
      else if (item.kind === 'coin') this.drawCoin(ctx, item.coin);
      else this.drawTrafficCar(ctx, item.car);
    }

    // Player sports car anchored in foreground
    this.drawPlayerCar(ctx);

    // Speed lines at high velocity
    if (this.mode === 'PLAYING' && this.speedKmh > 175) {
      this.drawSpeedLines(ctx, w, h);
    }

    // Particles & floating callouts
    for (const p of this.particles) {
      const alpha = 1 - p.life / p.maxLife;
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const f of this.popups) {
      const alpha = 1 - f.life / f.maxLife;
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = '700 18px "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(11, 8, 18, 0.9)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    // Subtle crash crimson flash
    if (this.crashing) {
      const flashAlpha = Math.max(0, (this.crashDelay / 0.72) * 0.42);
      ctx.fillStyle = `rgba(225, 29, 100, ${flashAlpha})`;
      ctx.fillRect(-30, -30, w + 60, h + 60);
    }

    ctx.restore();
  }

  private drawSkyAndBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const horizonY = h * 0.41;

    // Deep charcoal -> violet -> burgundy dusk sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    skyGrad.addColorStop(0, '#090610');
    skyGrad.addColorStop(0.45, '#1D0F33');
    skyGrad.addColorStop(0.78, '#461333');
    skyGrad.addColorStop(1, '#8C1D4E');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-20, -20, w + 40, horizonY + 25);

    // Subtle twinkling stars
    for (const star of this.stars) {
      const twinkle = 0.45 + 0.55 * Math.sin(this.timeElapsed * 2.1 + star.phase);
      ctx.fillStyle = `rgba(243, 232, 255, ${twinkle * 0.72})`;
      ctx.beginPath();
      ctx.arc(star.x * w, star.y * h, star.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Neon dusk sun/moon disc centered softly above horizon
    const sunX = w * 0.5 + this.roadCurve * w * 0.08;
    const sunY = horizonY - Math.min(w, h) * 0.06;
    const sunR = Math.min(w, h) * 0.13;

    const halo = ctx.createRadialGradient(sunX, sunY, sunR * 0.2, sunX, sunY, sunR * 2.8);
    halo.addColorStop(0, 'rgba(255, 62, 132, 0.42)');
    halo.addColorStop(0.4, 'rgba(139, 92, 246, 0.2)');
    halo.addColorStop(1, 'rgba(139, 92, 246, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 2.8, 0, Math.PI * 2);
    ctx.fill();

    const discGrad = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
    discGrad.addColorStop(0, '#FDE68A');
    discGrad.addColorStop(0.45, '#FF4D8D');
    discGrad.addColorStop(1, '#7C1D54');
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    // Horizon retro scan cutouts on disc bottom
    ctx.fillStyle = 'rgba(54, 15, 45, 0.72)';
    for (let i = 0; i < 4; i++) {
      const bandY = sunY + sunR * (0.14 + i * 0.18);
      const bandH = 2.5 + i * 2.2;
      ctx.fillRect(sunX - sunR - 4, bandY, sunR * 2 + 8, bandH);
    }

    // Parallax mountain / skyline silhouette
    const shift = -this.roadCurve * 38;
    ctx.fillStyle = '#150B22';
    ctx.beginPath();
    ctx.moveTo(-20, horizonY + 2);
    const towerCount = 24;
    for (let i = 0; i <= towerCount; i++) {
      const bx = (i / towerCount) * (w + 120) - 60 + (shift % 60);
      const seed = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      const bh = 22 + seed * (h * 0.14);
      ctx.lineTo(bx, horizonY - bh);
      ctx.lineTo(bx + (w + 120) / towerCount * 0.88, horizonY - bh);
      ctx.lineTo(bx + (w + 120) / towerCount * 0.88, horizonY - bh * 0.25);
    }
    ctx.lineTo(w + 40, horizonY + 2);
    ctx.closePath();
    ctx.fill();

    // Glowing city skyline windows
    for (let i = 0; i < towerCount; i++) {
      const bx = (i / towerCount) * (w + 120) - 60 + (shift % 60);
      const seed = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      const bh = 22 + seed * (h * 0.14);
      if (bh > 42) {
        const winColor = i % 3 === 0 ? 'rgba(255, 77, 141, 0.55)' : i % 3 === 1 ? 'rgba(216, 180, 254, 0.48)' : 'rgba(251, 191, 36, 0.48)';
        ctx.fillStyle = winColor;
        for (let r = 0; r < 3; r++) {
          ctx.fillRect(bx + 7, horizonY - bh + 9 + r * 10, 4, 4);
          ctx.fillRect(bx + 17, horizonY - bh + 12 + r * 10, 4, 4);
        }
      }
    }

    // Ground plane beneath horizon (dark violet-charcoal terrain)
    const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    groundGrad.addColorStop(0, '#1B0E2A');
    groundGrad.addColorStop(0.35, '#120A1E');
    groundGrad.addColorStop(1, '#0A0710');
    ctx.fillStyle = groundGrad;
    ctx.fillRect(-20, horizonY, w + 40, h - horizonY + 30);

    // Subtle neon horizon glow line
    ctx.fillStyle = 'rgba(255, 46, 126, 0.45)';
    ctx.fillRect(-20, horizonY - 1, w + 40, 2.5);
  }

  private drawRoadSurface(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const slices = 46;
    for (let i = 0; i < slices; i++) {
      const zFar = 1 - i / slices;
      const zNear = 1 - (i + 1) / slices;

      const bandPhase = Math.floor(zFar * 14 + this.roadScroll * 2.2) % 2;

      const fL = this.project(-1.0, zFar);
      const fR = this.project(1.0, zFar);
      const nL = this.project(-1.0, zNear);
      const nR = this.project(1.0, zNear);

      // Subtle grass/shoulder neon grid bands
      ctx.fillStyle = bandPhase === 0 ? 'rgba(42, 16, 58, 0.55)' : 'rgba(22, 10, 34, 0.55)';
      ctx.fillRect(-20, fL.sy, w + 40, Math.max(1, nL.sy - fL.sy + 1));

      // Asphalt body
      ctx.fillStyle = bandPhase === 0 ? '#181421' : '#1E182A';
      ctx.beginPath();
      ctx.moveTo(fL.sx, fL.sy);
      ctx.lineTo(fR.sx, fR.sy);
      ctx.lineTo(nR.sx, nR.sy + 1);
      ctx.lineTo(nL.sx, nL.sy + 1);
      ctx.closePath();
      ctx.fill();

      // Rumble curbs (burgundy & soft lilac glow)
      const fCurbL = this.project(-1.08, zFar);
      const fCurbR = this.project(1.08, zFar);
      const nCurbL = this.project(-1.08, zNear);
      const nCurbR = this.project(1.08, zNear);
      ctx.fillStyle = bandPhase === 0 ? '#E11D64' : '#3B254F';

      // Left curb
      ctx.beginPath();
      ctx.moveTo(fCurbL.sx, fCurbL.sy);
      ctx.lineTo(fL.sx, fL.sy);
      ctx.lineTo(nL.sx, nL.sy + 1);
      ctx.lineTo(nCurbL.sx, nCurbL.sy + 1);
      ctx.closePath();
      ctx.fill();

      // Right curb
      ctx.beginPath();
      ctx.moveTo(fR.sx, fR.sy);
      ctx.lineTo(fCurbR.sx, fCurbR.sy);
      ctx.lineTo(nCurbR.sx, nCurbR.sy + 1);
      ctx.lineTo(nR.sx, nR.sy + 1);
      ctx.closePath();
      ctx.fill();

      // Dashed neon lane dividers (3 lanes -> 2 inner dividers at -0.33 and +0.33)
      if (bandPhase === 0) {
        ctx.fillStyle = 'rgba(216, 180, 254, 0.72)';
        [-0.33, 0.33].forEach((divX) => {
          const halfW = 0.016;
          const dFL = this.project(divX - halfW, zFar);
          const dFR = this.project(divX + halfW, zFar);
          const dNL = this.project(divX - halfW, zNear);
          const dNR = this.project(divX + halfW, zNear);
          ctx.beginPath();
          ctx.moveTo(dFL.sx, dFL.sy);
          ctx.lineTo(dFR.sx, dFR.sy);
          ctx.lineTo(dNR.sx, dNR.sy + 1);
          ctx.lineTo(dNL.sx, dNL.sy + 1);
          ctx.closePath();
          ctx.fill();
        });
      }
    }

    // Crisp outer neon shoulder edges
    ctx.strokeStyle = 'rgba(255, 46, 126, 0.55)';
    ctx.lineWidth = 2;
    [-1.0, 1.0].forEach((edgeX) => {
      const top = this.project(edgeX, 1.0);
      const mid = this.project(edgeX, 0.45);
      const bot = this.project(edgeX, 0.0);
      ctx.beginPath();
      ctx.moveTo(top.sx, top.sy);
      ctx.quadraticCurveTo(mid.sx, mid.sy, bot.sx, bot.sy);
      ctx.stroke();
    });
  }

  private drawProp(ctx: CanvasRenderingContext2D, prop: SceneryProp): void {
    const pos = this.project(prop.side * prop.offset, prop.z);
    const s = pos.scale * prop.scale;
    if (s < 0.04) return;

    if (prop.kind === 'lamp') {
      const poleH = 155 * s;
      const armW = 36 * s * -prop.side;
      const lampColor = prop.hueVariant === 0 ? '#FF4D8D' : '#C084FC';

      // Pole
      ctx.strokeStyle = '#38274B';
      ctx.lineWidth = Math.max(1.5, 5.5 * s);
      ctx.beginPath();
      ctx.moveTo(pos.sx, pos.sy);
      ctx.lineTo(pos.sx, pos.sy - poleH);
      ctx.lineTo(pos.sx + armW, pos.sy - poleH - 6 * s);
      ctx.stroke();

      // Lamp bulb glow
      const gx = pos.sx + armW;
      const gy = pos.sy - poleH - 5 * s;
      const glow = ctx.createRadialGradient(gx, gy, 1, gx, gy, 32 * s);
      glow.addColorStop(0, lampColor);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(gx, gy, 32 * s, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFF5FA';
      ctx.beginPath();
      ctx.arc(gx, gy, Math.max(1.5, 4.2 * s), 0, Math.PI * 2);
      ctx.fill();

      // Light pool cast onto road
      const pool = ctx.createRadialGradient(gx, pos.sy, 1, gx, pos.sy, 58 * s);
      pool.addColorStop(0, prop.hueVariant === 0 ? 'rgba(255, 77, 141, 0.22)' : 'rgba(192, 132, 252, 0.2)');
      pool.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.ellipse(gx, pos.sy, 58 * s, 12 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (prop.kind === 'tree') {
      const h = 115 * s;
      const w = 48 * s;

      // Trunk
      ctx.fillStyle = '#241428';
      ctx.fillRect(pos.sx - 4 * s, pos.sy - h * 0.28, 8 * s, h * 0.28);

      // Stylized tiered pine canopy with neon rim light
      const foliageColors = ['#26143D', '#321338', '#1C1B3A'];
      ctx.fillStyle = foliageColors[prop.hueVariant % foliageColors.length];
      for (let t = 0; t < 3; t++) {
        const tierY = pos.sy - h * (0.24 + t * 0.22);
        const tierW = w * (1 - t * 0.22);
        const tierH = h * 0.36;
        ctx.beginPath();
        ctx.moveTo(pos.sx, tierY - tierH);
        ctx.lineTo(pos.sx - tierW * 0.5, tierY);
        ctx.lineTo(pos.sx + tierW * 0.5, tierY);
        ctx.closePath();
        ctx.fill();
      }
      // Subtle rim highlight on road-facing edge
      ctx.strokeStyle = 'rgba(216, 180, 254, 0.24)';
      ctx.lineWidth = Math.max(1, 1.8 * s);
      ctx.beginPath();
      ctx.moveTo(pos.sx, pos.sy - h * 1.04);
      ctx.lineTo(pos.sx + (prop.side === -1 ? w * 0.34 : -w * 0.34), pos.sy - h * 0.3);
      ctx.stroke();
      return;
    }

    if (prop.kind === 'building') {
      const bw = (95 + (prop.hueVariant % 2) * 35) * s;
      const bh = (180 + prop.hueVariant * 45) * s;
      const bx = pos.sx - bw * 0.5;
      const by = pos.sy - bh;

      ctx.fillStyle = prop.hueVariant % 2 === 0 ? '#180E29' : '#210E25';
      ctx.fillRect(bx, by, bw, bh);

      // Glowing neon roof trim
      ctx.fillStyle = prop.hueVariant % 2 === 0 ? 'rgba(139, 92, 246, 0.65)' : 'rgba(255, 46, 126, 0.65)';
      ctx.fillRect(bx, by, bw, Math.max(1.5, 4 * s));

      // Lit windows
      const cols = 3;
      const rows = 5;
      const winColor = prop.hueVariant % 3 === 0 ? 'rgba(251, 191, 36, 0.5)' : 'rgba(216, 180, 254, 0.45)';
      ctx.fillStyle = winColor;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if ((r * 3 + c + prop.hueVariant) % 2 === 0) {
            ctx.fillRect(
              bx + bw * (0.16 + c * 0.27),
              by + bh * (0.1 + r * 0.16),
              bw * 0.14,
              bh * 0.06
            );
          }
        }
      }
    }
  }

  private drawCoin(ctx: CanvasRenderingContext2D, coin: CoinItem): void {
    const pos = this.project(coin.x, coin.z);
    const s = pos.scale;
    const hover = Math.sin(this.timeElapsed * 5.2 + coin.spinOffset) * 8 * s;
    const spin = Math.abs(Math.cos(this.timeElapsed * 4.5 + coin.spinOffset));
    const r = Math.max(4, 24 * s);
    const cx = pos.sx;
    const cy = pos.sy - 26 * s + hover;

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(pos.sx, pos.sy - 2 * s, r * 0.72, r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();

    // Neon halo
    const glow = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 1.9);
    glow.addColorStop(0, 'rgba(251, 191, 36, 0.65)');
    glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.9, 0, Math.PI * 2);
    ctx.fill();

    // Spinning coin body
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(Math.max(0.18, spin), 1);

    ctx.fillStyle = '#FBBF24';
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = Math.max(1.5, 3 * s);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#D97706';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.66, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FEF9C3';
    ctx.font = `700 ${Math.round(r * 0.9)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('$', 0, 1);

    ctx.restore();
  }

  private drawTrafficCar(ctx: CanvasRenderingContext2D, car: TrafficCar): void {
    const pos = this.project(car.x, car.z);
    const s = pos.scale;
    const isTall = car.kind === 'suv' || car.kind === 'van';
    const w = (isTall ? 142 : 128) * s;
    const h = (isTall ? 88 : 66) * s;
    const cx = pos.sx;
    const bottomY = pos.sy;

    // Grounded contact shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.beginPath();
    ctx.ellipse(cx, bottomY, w * 0.58, Math.max(2, 12 * s), 0, 0, Math.PI * 2);
    ctx.fill();

    // Tires with subtle tread shimmer
    const tireW = w * 0.18;
    const tireH = Math.max(3, 18 * s);
    ctx.fillStyle = '#09070D';
    ctx.fillRect(cx - w * 0.48, bottomY - tireH, tireW, tireH);
    ctx.fillRect(cx + w * 0.30, bottomY - tireH, tireW, tireH);

    // Lower body chassis
    const bodyY = bottomY - h * 0.62;
    const bodyH = h * 0.48;
    ctx.fillStyle = car.bodyColor;
    ctx.beginPath();
    ctx.roundRect(cx - w * 0.5, bodyY, w, bodyH, Math.max(2, 10 * s));
    ctx.fill();

    // Upper cabin
    const cabW = isTall ? w * 0.82 : w * 0.68;
    const cabH = isTall ? h * 0.46 : h * 0.42;
    const cabY = bodyY - cabH + 3 * s;
    ctx.fillStyle = car.bodyColor;
    ctx.beginPath();
    ctx.roundRect(cx - cabW * 0.5, cabY, cabW, cabH, Math.max(2, 9 * s));
    ctx.fill();

    // Rear windshield glass
    ctx.fillStyle = '#120C1D';
    ctx.beginPath();
    ctx.roundRect(
      cx - cabW * 0.42,
      cabY + cabH * 0.18,
      cabW * 0.84,
      cabH * 0.56,
      Math.max(1.5, 5 * s)
    );
    ctx.fill();

    // Neon trim bar & glowing taillights
    ctx.fillStyle = car.accentColor;
    ctx.fillRect(cx - w * 0.44, bodyY + bodyH * 0.36, w * 0.22, Math.max(2, 7 * s));
    ctx.fillRect(cx + w * 0.22, bodyY + bodyH * 0.36, w * 0.22, Math.max(2, 7 * s));

    // Taillight glow
    ctx.fillStyle = 'rgba(255, 46, 126, 0.32)';
    ctx.beginPath();
    ctx.arc(cx - w * 0.33, bodyY + bodyH * 0.42, 18 * s, 0, Math.PI * 2);
    ctx.arc(cx + w * 0.33, bodyY + bodyH * 0.42, 18 * s, 0, Math.PI * 2);
    ctx.fill();

    // Rear bumper diffuser
    ctx.fillStyle = 'rgba(10, 7, 16, 0.85)';
    ctx.fillRect(cx - w * 0.36, bottomY - bodyH * 0.26, w * 0.72, bodyH * 0.18);
  }

  private drawPlayerCar(ctx: CanvasRenderingContext2D): void {
    const pos = this.project(this.playerX, 0.085);
    const bounce = Math.sin(this.wheelSpin * 1.4) * (1.2 + this.speedKmh / 180);
    const w = Math.min(186, this.width * 0.32);
    const h = w * 0.48;
    const cx = pos.sx;
    const baseY = this.height * 0.88 + bounce;

    ctx.save();
    ctx.translate(cx, baseY);
    ctx.rotate(this.steerAngle * 0.075);

    // Underglow neon reflection on road
    const under = ctx.createRadialGradient(0, -h * 0.06, w * 0.08, 0, -h * 0.06, w * 0.68);
    under.addColorStop(0, this.inputs.brake ? 'rgba(255, 30, 86, 0.55)' : 'rgba(192, 38, 94, 0.42)');
    under.addColorStop(0.55, 'rgba(124, 58, 237, 0.2)');
    under.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = under;
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.04, w * 0.68, h * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    // Grounded contact shadow
    ctx.fillStyle = 'rgba(5, 3, 10, 0.78)';
    ctx.beginPath();
    ctx.ellipse(0, 2, w * 0.54, h * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();

    // Wide rear racing tires with animated tread lines
    const treadShift = (this.wheelSpin * 6) % 8;
    [-w * 0.46, w * 0.29].forEach((tx) => {
      ctx.fillStyle = '#07050A';
      ctx.beginPath();
      ctx.roundRect(tx, -h * 0.34, w * 0.17, h * 0.36, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(192, 165, 224, 0.24)';
      ctx.lineWidth = 2;
      for (let t = 0; t < 3; t++) {
        const ty = -h * 0.30 + ((t * 9 + treadShift) % (h * 0.28));
        ctx.beginPath();
        ctx.moveTo(tx + 3, ty);
        ctx.lineTo(tx + w * 0.17 - 3, ty);
        ctx.stroke();
      }
    });

    // Main sculpted sports car body (deep metallic charcoal-violet -> burgundy)
    const bodyGrad = ctx.createLinearGradient(-w * 0.5, -h, w * 0.5, 0);
    bodyGrad.addColorStop(0, '#2C1442');
    bodyGrad.addColorStop(0.5, '#59183E');
    bodyGrad.addColorStop(1, '#241135');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, -h * 0.12);
    ctx.lineTo(-w * 0.47, -h * 0.56);
    ctx.lineTo(-w * 0.34, -h * 0.68);
    ctx.lineTo(w * 0.34, -h * 0.68);
    ctx.lineTo(w * 0.47, -h * 0.56);
    ctx.lineTo(w * 0.5, -h * 0.12);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(216, 180, 254, 0.32)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Tinted fastback roof & rear window
    const cabGrad = ctx.createLinearGradient(0, -h * 1.05, 0, -h * 0.58);
    cabGrad.addColorStop(0, '#130A21');
    cabGrad.addColorStop(1, '#311A4D');
    ctx.fillStyle = cabGrad;
    ctx.beginPath();
    ctx.moveTo(-w * 0.32, -h * 0.65);
    ctx.lineTo(-w * 0.22, -h * 0.98);
    ctx.lineTo(w * 0.22, -h * 0.98);
    ctx.lineTo(w * 0.32, -h * 0.65);
    ctx.closePath();
    ctx.fill();

    // Subtle reflection stripe on windshield
    ctx.fillStyle = 'rgba(216, 180, 254, 0.16)';
    ctx.beginPath();
    ctx.moveTo(-w * 0.18, -h * 0.92);
    ctx.lineTo(w * 0.04, -h * 0.92);
    ctx.lineTo(-w * 0.04, -h * 0.69);
    ctx.lineTo(-w * 0.24, -h * 0.69);
    ctx.closePath();
    ctx.fill();

    // Rear neon lightbar & brake glare
    const brakeIntensity = this.inputs.brake ? 1 : 0.72;
    ctx.fillStyle = this.inputs.brake ? '#FF1E56' : '#E11D64';
    ctx.fillRect(-w * 0.41, -h * 0.47, w * 0.82, h * 0.075);

    ctx.fillStyle = `rgba(255, 46, 126, ${brakeIntensity * 0.55})`;
    ctx.beginPath();
    ctx.ellipse(-w * 0.32, -h * 0.43, w * 0.18, h * 0.18, 0, 0, Math.PI * 2);
    ctx.ellipse(w * 0.32, -h * 0.43, w * 0.18, h * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bright center LED highlights
    ctx.fillStyle = this.inputs.brake ? '#FFE4E6' : '#FDA4AF';
    ctx.fillRect(-w * 0.38, -h * 0.455, w * 0.18, h * 0.032);
    ctx.fillRect(w * 0.20, -h * 0.455, w * 0.18, h * 0.032);

    // Aggressive rear spoiler wing
    ctx.fillStyle = '#150B22';
    ctx.fillRect(-w * 0.38, -h * 0.74, w * 0.04, h * 0.14);
    ctx.fillRect(w * 0.34, -h * 0.74, w * 0.04, h * 0.14);
    ctx.fillStyle = '#2A1640';
    ctx.beginPath();
    ctx.roundRect(-w * 0.48, -h * 0.80, w * 0.96, h * 0.085, 4);
    ctx.fill();
    ctx.fillStyle = '#FF2E7E';
    ctx.fillRect(-w * 0.45, -h * 0.74, w * 0.9, 2);

    // Rear diffuser & twin exhausts
    ctx.fillStyle = '#0D0814';
    ctx.beginPath();
    ctx.roundRect(-w * 0.36, -h * 0.22, w * 0.72, h * 0.16, 4);
    ctx.fill();

    // Exhaust flames while accelerating
    if (this.mode === 'PLAYING' && this.inputs.accel && !this.crashing) {
      const flameLen = (12 + Math.random() * 14) * (w / 170);
      [-w * 0.22, w * 0.22].forEach((ex) => {
        const fg = ctx.createRadialGradient(ex, -h * 0.11, 2, ex, -h * 0.11, flameLen);
        fg.addColorStop(0, '#FEF08A');
        fg.addColorStop(0.5, '#FF2E7E');
        fg.addColorStop(1, 'rgba(139, 92, 246, 0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(ex, -h * 0.11, flameLen, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Small license plate accent
    ctx.fillStyle = '#1E142D';
    ctx.fillRect(-w * 0.1, -h * 0.32, w * 0.2, h * 0.09);
    ctx.strokeStyle = 'rgba(245, 196, 105, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-w * 0.1, -h * 0.32, w * 0.2, h * 0.09);

    ctx.restore();
  }

  private drawSpeedLines(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const intensity = Math.min(1, (this.speedKmh - 175) / 100);
    ctx.strokeStyle = `rgba(216, 180, 254, ${intensity * 0.22})`;
    ctx.lineWidth = 2;
    const count = 10;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const seed = (this.timeElapsed * 8 + i * 1.7) % 1;
      const xStart = w * 0.5 + side * (w * 0.28 + seed * w * 0.18);
      const yStart = h * (0.28 + seed * 0.45);
      ctx.beginPath();
      ctx.moveTo(xStart, yStart);
      ctx.lineTo(xStart + side * 48 * intensity, yStart + 65 * intensity);
      ctx.stroke();
    }
  }
}
