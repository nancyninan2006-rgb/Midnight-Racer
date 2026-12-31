import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Flame,
  Home,
  Octagon,
  Pause,
  Play,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  HudSnapshot,
  RacingInputs,
  RacingMode,
  VelvetDriftEngine,
} from './racingEngine';
import { racingAudio } from './racingAudio';

function formatDistance(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${meters} m`;
}

function TitleLockup() {
  return (
    <div className="flex flex-col items-center gap-2 select-none">
      <svg
        width="68"
        height="40"
        viewBox="0 0 88 52"
        fill="none"
        aria-hidden="true"
        className="drop-shadow-[0_0_20px_rgba(255,46,126,0.55)]"
      >
        <defs>
          <linearGradient id="vd-wing" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FBBF24" />
            <stop offset="50%" stopColor="#FF2E7E" />
            <stop offset="100%" stopColor="#8B5CF6" />
          </linearGradient>
        </defs>
        <path
          d="M8 38L26 12h14L22 38H8zm24 0L50 12h14L46 38H32zm24 0l10-15h12L68 38H56z"
          fill="url(#vd-wing)"
        />
        <rect x="6" y="42" width="76" height="3" rx="1.5" fill="#FF2E7E" opacity="0.85" />
      </svg>
      <h1
        className="font-racing font-bold tracking-wider text-center text-[#FAF5FF] leading-none"
        style={{
          fontSize: 'clamp(2.5rem, 6.5vw, 4.25rem)',
          textShadow: '0 4px 26px rgba(255, 46, 126, 0.55), 0 0 40px rgba(139, 92, 246, 0.45)',
        }}
      >
        VELVET DRIFT
      </h1>
    </div>
  );
}

const INITIAL_HUD: HudSnapshot = {
  speedKmh: 0,
  score: 0,
  distanceM: 0,
  coins: 0,
  nearMisses: 0,
  bestScore: 0,
  isNewBest: false,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<VelvetDriftEngine | null>(null);

  const [mode, setMode] = useState<RacingMode>('TITLE');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [muted, setMuted] = useState<boolean>(() => racingAudio.isMuted());
  const [pressed, setPressed] = useState<RacingInputs>({
    left: false,
    right: false,
    accel: false,
    brake: false,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new VelvetDriftEngine(
      canvas,
      (snapshot) => setHud(snapshot),
      (nextMode, snapshot) => {
        setMode(nextMode);
        setHud(snapshot);
        setPressed({ left: false, right: false, accel: false, brake: false });
      }
    );
    engineRef.current = engine;
    engine.startLoop();

    const onResize = () => engine.resize();
    const onBlur = () => {
      engine.clearInputs();
      setPressed({ left: false, right: false, accel: false, brake: false });
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onBlur);
      engine.stopLoop();
      engineRef.current = null;
    };
  }, []);

  const setControl = useCallback((key: keyof RacingInputs, value: boolean) => {
    if (engineRef.current) {
      engineRef.current.inputs[key] = value;
    }
    setPressed((prev) => (prev[key] === value ? prev : { ...prev, [key]: value }));
  }, []);

  const handleStart = useCallback(() => {
    racingAudio.ensureContext();
    racingAudio.playClick();
    engineRef.current?.startGame();
  }, []);

  const handleRestart = useCallback(() => {
    racingAudio.ensureContext();
    racingAudio.playClick();
    engineRef.current?.startGame();
  }, []);

  const handlePauseToggle = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    racingAudio.playClick();
    if (eng.mode === 'PLAYING') eng.pauseGame();
    else if (eng.mode === 'PAUSED') eng.resumeGame();
  }, []);

  const handleMainMenu = useCallback(() => {
    racingAudio.playClick();
    engineRef.current?.returnToTitle();
  }, []);

  const handleToggleMute = useCallback(() => {
    const next = racingAudio.toggleMute();
    setMuted(next);
    if (!next && engineRef.current?.mode === 'PLAYING') {
      racingAudio.setEngineActive(true);
    }
  }, []);

  // Keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      if (code === 'KeyM') {
        handleToggleMute();
        return;
      }

      if (mode === 'TITLE' && (code === 'Enter' || code === 'Space')) {
        e.preventDefault();
        handleStart();
        return;
      }

      if (mode === 'GAME_OVER' && (code === 'Enter' || code === 'Space')) {
        e.preventDefault();
        handleRestart();
        return;
      }

      if (code === 'Escape' || code === 'KeyP' || (code === 'Space' && (mode === 'PLAYING' || mode === 'PAUSED'))) {
        e.preventDefault();
        handlePauseToggle();
        return;
      }

      if (mode !== 'PLAYING') return;

      if (code === 'ArrowLeft' || code === 'KeyA') {
        e.preventDefault();
        setControl('left', true);
      } else if (code === 'ArrowRight' || code === 'KeyD') {
        e.preventDefault();
        setControl('right', true);
      } else if (code === 'ArrowUp' || code === 'KeyW') {
        e.preventDefault();
        setControl('accel', true);
      } else if (code === 'ArrowDown' || code === 'KeyS') {
        e.preventDefault();
        setControl('brake', true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      if (code === 'ArrowLeft' || code === 'KeyA') setControl('left', false);
      else if (code === 'ArrowRight' || code === 'KeyD') setControl('right', false);
      else if (code === 'ArrowUp' || code === 'KeyW') setControl('accel', false);
      else if (code === 'ArrowDown' || code === 'KeyS') setControl('brake', false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handlePauseToggle, handleRestart, handleStart, handleToggleMute, mode, setControl]);

  const speedPct = Math.min(100, (hud.speedKmh / 290) * 100);

  const bindDriveButton = (key: keyof RacingInputs) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
      racingAudio.ensureContext();
      setControl(key, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      setControl(key, false);
    },
    onPointerCancel: () => setControl(key, false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#0B0812] select-none">
      {/* Isolated Full-Viewport 3D-Style Highway Canvas */}
      <canvas
        ref={canvasRef}
        className="block w-full h-full"
        aria-label="Velvet Drift neon highway racing track"
      />

      {/* TITLE SCREEN OVERLAY */}
      {mode === 'TITLE' && (
        <div
          className="fixed inset-0 z-30 flex flex-col items-center justify-center p-6"
          style={{
            background:
              'radial-gradient(circle at 50% 44%, rgba(12, 7, 22, 0.34) 0%, rgba(11, 8, 18, 0.68) 70%, rgba(11, 8, 18, 0.86) 100%)',
          }}
        >
          <div className="animate-modal-pop flex flex-col items-center text-center max-w-md w-full gap-6">
            <TitleLockup />

            <p className="text-sm sm:text-base text-[#E2D6F2] leading-relaxed max-w-sm drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
              Weave through neon highway traffic, collect golden coins, and push your speed higher as the skyline rushes past.
            </p>

            <div className="flex flex-col items-center gap-3 w-full">
              <button
                type="button"
                onClick={handleStart}
                className="w-full sm:w-auto min-w-[230px] px-9 py-3.5 rounded-xl bg-gradient-to-r from-[#E11D64] via-[#C0265E] to-[#7C3AED] hover:brightness-110 text-white font-racing font-bold text-lg tracking-wider shadow-[0_12px_32px_-6px_rgba(225,29,100,0.62)] active:scale-[0.97] transition-all cursor-pointer inline-flex items-center justify-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8B4FE]"
              >
                <Play className="w-5 h-5 fill-current" />
                <span>START GAME</span>
              </button>

              {hud.bestScore > 0 && (
                <div className="flex items-center gap-2 text-xs sm:text-sm text-[#FBBF24] drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">
                  <Trophy className="w-4 h-4" />
                  <span>Best Score</span>
                  <span className="font-mono-num font-bold">
                    {hud.bestScore.toLocaleString()}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-[#C8B9DC] drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
              <span>Arrows / WASD or On-Screen Pedals</span>
              <span aria-hidden="true">·</span>
              <span>Esc Pause</span>
              <span aria-hidden="true">·</span>
              <span>M Sound</span>
            </div>

            <a
              href="/velvet-drift.html"
              download="velvet-drift.html"
              className="inline-flex items-center gap-1.5 text-xs text-[#D8B4FE] hover:text-white underline underline-offset-4 decoration-[#D8B4FE]/40 hover:decoration-white transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Single-File HTML</span>
            </a>
          </div>
        </div>
      )}

      {/* LIVE GAME DASHBOARD (Low Occlusion Perimeter HUD) */}
      {mode !== 'TITLE' && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 sm:p-5">
          {/* Top Bar: Metrics & Action Buttons */}
          <div className="flex items-start justify-between gap-2 sm:gap-4">
            {/* Speed & Distance Cluster */}
            <div className="neon-panel rounded-xl px-3 py-2 sm:px-4 sm:py-2.5 min-w-[116px] sm:min-w-[148px]">
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono-num text-xl sm:text-3xl font-bold leading-none text-[#FAF5FF]">
                  {hud.speedKmh}
                </span>
                <span className="text-[10px] sm:text-xs font-racing tracking-wider text-[#D8B4FE]">
                  KM/H
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#241634] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] via-[#FF2E7E] to-[#FBBF24] transition-[width] duration-75"
                  style={{ width: `${speedPct}%` }}
                />
              </div>
              <div className="mt-1 flex items-center justify-between text-[10px] sm:text-xs text-[#C8B9DC]">
                <span>Distance</span>
                <span className="font-mono-num font-semibold text-[#FAF5FF]">
                  {formatDistance(hud.distanceM)}
                </span>
              </div>
            </div>

            {/* Score / Coins / Best Cluster */}
            <div className="neon-panel rounded-xl px-3 py-2 sm:px-4 sm:py-2.5 flex items-center gap-3 sm:gap-5">
              <div className="text-right">
                <div className="text-[10px] text-[#A99BBD]">Score</div>
                <div className="font-mono-num text-sm sm:text-xl font-bold text-[#FAF5FF] leading-tight">
                  {hud.score.toLocaleString()}
                </div>
              </div>

              <div className="text-right">
                <div className="text-[10px] text-[#A99BBD]">Coins</div>
                <div className="font-mono-num text-sm sm:text-xl font-bold text-[#FBBF24] leading-tight">
                  {hud.coins}
                </div>
              </div>

              <div className="hidden md:block text-right">
                <div className="text-[10px] text-[#A99BBD]">Best</div>
                <div className="font-mono-num text-sm sm:text-xl font-bold text-[#D8B4FE] leading-tight">
                  {hud.bestScore.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={handleRestart}
                aria-label="Restart game"
                title="Restart game"
                className="neon-panel w-9 h-9 sm:w-10 sm:h-10 rounded-lg text-[#F0E8FA] hover:border-[#D8B4FE]/45 hover:bg-[#241638] flex items-center justify-center cursor-pointer transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
                title={muted ? 'Sound On (M)' : 'Sound Off (M)'}
                className="neon-panel w-9 h-9 sm:w-10 sm:h-10 rounded-lg text-[#F0E8FA] hover:border-[#D8B4FE]/45 hover:bg-[#241638] flex items-center justify-center cursor-pointer transition-colors"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 text-[#A99BBD]" />
                ) : (
                  <Volume2 className="w-4 h-4 text-[#D8B4FE]" />
                )}
              </button>

              <button
                type="button"
                onClick={handlePauseToggle}
                aria-label={mode === 'PAUSED' ? 'Resume game' : 'Pause game'}
                title={mode === 'PAUSED' ? 'Resume (Esc)' : 'Pause (Esc)'}
                className="neon-panel w-9 h-9 sm:w-10 sm:h-10 rounded-lg text-[#F0E8FA] hover:border-[#FF2E7E]/55 hover:bg-[#241638] flex items-center justify-center cursor-pointer transition-colors"
              >
                {mode === 'PAUSED' ? (
                  <Play className="w-4 h-4 fill-current text-[#FBBF24]" />
                ) : (
                  <Pause className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Bottom Driving Controls (Steering Left/Right + Brake/Accelerate) */}
          {mode === 'PLAYING' && (
            <div className="flex items-end justify-between gap-3 pb-1">
              {/* Left & Right Steering */}
              <div className="pointer-events-auto flex items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  aria-label="Steer left"
                  {...bindDriveButton('left')}
                  className={`drive-btn w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border flex items-center justify-center cursor-pointer ${
                    pressed.left
                      ? 'is-pressed bg-[#7C3AED]/85 border-[#D8B4FE] text-white shadow-[0_0_24px_rgba(139,92,246,0.6)]'
                      : 'bg-[#140D22]/72 border-[#D8B4FE]/28 text-[#EFE6FC] hover:border-[#D8B4FE]/55'
                  }`}
                >
                  <ChevronLeft className="w-8 h-8" />
                </button>

                <button
                  type="button"
                  aria-label="Steer right"
                  {...bindDriveButton('right')}
                  className={`drive-btn w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border flex items-center justify-center cursor-pointer ${
                    pressed.right
                      ? 'is-pressed bg-[#7C3AED]/85 border-[#D8B4FE] text-white shadow-[0_0_24px_rgba(139,92,246,0.6)]'
                      : 'bg-[#140D22]/72 border-[#D8B4FE]/28 text-[#EFE6FC] hover:border-[#D8B4FE]/55'
                  }`}
                >
                  <ChevronRight className="w-8 h-8" />
                </button>
              </div>

              {/* Brake & Accelerate Pedals */}
              <div className="pointer-events-auto flex items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  aria-label="Brake"
                  {...bindDriveButton('brake')}
                  className={`drive-btn px-3.5 h-14 sm:w-20 sm:h-16 rounded-2xl border flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                    pressed.brake
                      ? 'is-pressed bg-[#9F1239]/90 border-[#FF6B8B] text-white shadow-[0_0_24px_rgba(225,29,100,0.65)]'
                      : 'bg-[#1F0E1D]/74 border-[#FF2E7E]/32 text-[#FFD1E0] hover:border-[#FF2E7E]/65'
                  }`}
                >
                  <Octagon className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span className="font-racing text-[10px] sm:text-[11px] font-semibold tracking-wider">
                    BRAKE
                  </span>
                </button>

                <button
                  type="button"
                  aria-label="Accelerate"
                  {...bindDriveButton('accel')}
                  className={`drive-btn px-4 h-14 sm:w-22 sm:h-16 rounded-2xl border flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                    pressed.accel
                      ? 'is-pressed bg-[#C0265E]/95 border-[#FBBF24] text-white shadow-[0_0_28px_rgba(251,191,36,0.55)]'
                      : 'bg-[#2A1030]/78 border-[#FBBF24]/38 text-[#FEF3C7] hover:border-[#FBBF24]/75'
                  }`}
                >
                  <Flame className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span className="font-racing text-[10px] sm:text-[11px] font-semibold tracking-wider">
                    GAS
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* PAUSE MODAL */}
      {mode === 'PAUSED' && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#0B0712]/72 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-heading"
        >
          <div className="animate-modal-pop w-full max-w-xs rounded-2xl bg-[#160E24] border border-[#D8B4FE]/25 p-6 shadow-[0_28px_60px_rgba(0,0,0,0.85)] text-center flex flex-col gap-5">
            <div>
              <h2
                id="pause-heading"
                className="font-racing text-3xl font-bold tracking-wider text-[#FAF5FF]"
              >
                PAUSED
              </h2>
              <p className="text-xs text-[#A99BBD] mt-1">
                {formatDistance(hud.distanceM)} · Score {hud.score.toLocaleString()}
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handlePauseToggle}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#E11D64] to-[#7C3AED] hover:brightness-110 text-white font-racing font-semibold tracking-wide cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Resume</span>
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="w-full py-2.5 px-4 rounded-xl bg-[#251839] hover:bg-[#32214C] border border-[#D8B4FE]/18 text-[#F0E8FA] text-sm font-medium cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restart</span>
              </button>
              <button
                type="button"
                onClick={handleMainMenu}
                className="w-full py-2 px-4 rounded-xl text-[#A99BBD] hover:text-white text-sm cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <Home className="w-4 h-4" />
                <span>Main Menu</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAME OVER MODAL */}
      {mode === 'GAME_OVER' && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#0B0712]/78 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gameover-heading"
        >
          <div className="animate-modal-pop w-full max-w-sm rounded-2xl bg-[#160E24] border border-[#FF2E7E]/40 p-6 sm:p-7 shadow-[0_28px_70px_rgba(0,0,0,0.88),0_0_55px_-18px_rgba(255,46,126,0.5)] flex flex-col gap-5">
            <div className="text-center">
              <h2
                id="gameover-heading"
                className="font-racing text-3xl sm:text-4xl font-bold tracking-wider text-[#FAF5FF]"
              >
                GAME OVER
              </h2>
              {hud.isNewBest && (
                <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#FBBF24]">
                  <Trophy className="w-3.5 h-3.5" />
                  <span>New Best Score!</span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="rounded-xl bg-[#221434] border border-[#D8B4FE]/14 py-3 px-2">
                <div className="text-[11px] text-[#A99BBD]">Final Score</div>
                <div className="font-mono-num text-xl font-bold text-[#FBBF24] mt-0.5">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl bg-[#221434] border border-[#D8B4FE]/14 py-3 px-2">
                <div className="text-[11px] text-[#A99BBD]">Best Score</div>
                <div className="font-mono-num text-xl font-bold text-[#D8B4FE] mt-0.5">
                  {hud.bestScore.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl bg-[#221434] border border-[#D8B4FE]/14 py-2.5 px-2">
                <div className="text-[11px] text-[#A99BBD]">Distance</div>
                <div className="font-mono-num text-base font-semibold text-[#FAF5FF] mt-0.5">
                  {formatDistance(hud.distanceM)}
                </div>
              </div>
              <div className="rounded-xl bg-[#221434] border border-[#D8B4FE]/14 py-2.5 px-2">
                <div className="text-[11px] text-[#A99BBD]">Coins</div>
                <div className="font-mono-num text-base font-semibold text-[#FDE047] mt-0.5">
                  {hud.coins}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleRestart}
                className="w-full py-3 px-5 rounded-xl bg-gradient-to-r from-[#E11D64] via-[#C0265E] to-[#7C3AED] hover:brightness-110 text-white font-racing font-bold tracking-wider shadow-[0_12px_28px_-8px_rgba(225,29,100,0.58)] cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restart</span>
              </button>
              <button
                type="button"
                onClick={handleMainMenu}
                className="w-full py-2.5 px-4 rounded-xl bg-[#251839] hover:bg-[#32214C] border border-[#D8B4FE]/18 text-[#EFE6FC] text-sm font-medium cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Home className="w-4 h-4" />
                <span>Main Menu</span>
              </button>
              <a
                href="/velvet-drift.html"
                download="velvet-drift.html"
                className="w-full py-1.5 text-center text-xs text-[#C8B9DC] hover:text-white underline underline-offset-4 decoration-[#D8B4FE]/35 inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Single-File HTML</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
