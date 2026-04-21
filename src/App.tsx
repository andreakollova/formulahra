/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { supabase, LapRecord } from './lib/supabase';

// --- Constants & Config ---
const TRACK_WIDTH = 56;
const TRACK_LIMIT_THRESHOLD = TRACK_WIDTH / 2 + 5; 
const RACING_LINE_DRS_THRESHOLD = 15; 
const FPS = 60;

const TRACKS: Record<string, { name: string, path: string, startLine: { x: number, y: number }, description: string }> = {
  MONZA: {
    name: 'MONZA',
    description: 'The Temple of Speed. High velocity, heavy braking.',
    path: "M 200,600 L 750,600 C 800,600 850,580 880,550 C 920,500 920,400 880,350 L 500,100 C 480,85 450,100 440,120 L 420,180 C 415,200 400,210 380,210 L 150,210 C 120,210 100,230 100,260 L 100,500 C 100,550 130,600 200,600 Z",
    startLine: { x: 450, y: 600 },
  },
  SPA: {
    name: 'SPA-FRANCORCHAMPS',
    description: 'The Ardennes forest. Legendary flow and elevation.',
    path: "M 100,400 L 150,380 C 170,370 180,350 180,330 L 180,150 C 180,100 230,80 300,100 L 600,150 C 650,160 700,200 720,250 L 850,500 C 870,550 850,600 800,620 L 500,650 C 450,650 400,630 380,600 L 300,500 C 280,480 250,470 220,480 L 100,550 C 50,580 20,500 50,450 L 100,400 Z",
    startLine: { x: 400, y: 115 },
  },
  SUZUKA: {
    name: 'SUZUKA',
    description: 'Precision S-curves and a technical crossover.',
    path: "M 100,600 C 50,600 50,550 100,500 L 250,500 C 300,500 320,480 320,450 C 320,420 300,400 250,400 L 100,400 C 50,400 50,350 100,300 L 400,300 C 450,300 500,250 500,200 C 500,150 450,100 400,100 L 200,100 C 150,100 150,50 200,50 L 800,50 C 850,50 900,100 900,200 C 900,300 850,350 800,350 L 600,350 C 550,350 500,400 500,500 C 500,600 550,650 600,650 L 900,650 C 950,650 950,750 900,750 L 200,750 C 150,750 100,700 100,600 Z",
    startLine: { x: 500, y: 750 },
  }
};

const TEAMS: Record<string, { name: string, color: string }> = {
  MERCEDES: { name: 'MERCEDES-AMG', color: '#25f6d2' },
  FERRARI: { name: 'SCUDERIA FERRARI', color: '#e8022d' },
  MCLAREN: { name: 'MCLAREN', color: '#ff8002' },
  HAAS: { name: 'HAAS', color: '#b6babd' },
  ALPINE: { name: 'ALPINE', color: '#0493cc' },
  REDBULL: { name: 'RED BULL RACING', color: '#3671c6' },
  RB: { name: 'RB F1 TEAM', color: '#6792ff' },
  AUDI: { name: 'AUDI', color: '#02877c' },
  WILLIAMS: { name: 'WILLIAMS', color: '#65c4ff' },
  CADILLAC: { name: 'CADILLAC', color: '#8a9099' },
  ASTON: { name: 'ASTON MARTIN', color: '#239971' },
};

type GameState = 'SETUP' | 'PRE_LAP' | 'LIGHTS' | 'RACING' | 'FINISHED';

interface SectorTimes {
  s1: number | null;
  s2: number | null;
  s3: number | null;
}

// --- Components ---

export default function App() {
  const [gameState, setGameState] = useState<GameState>('SETUP');
  const [currentTrackId, setCurrentTrackId] = useState<string>('MONZA');
  const [driverName, setDriverName] = useState('LEWIS');
  const [teamId, setTeamId] = useState<string>('MERCEDES');
  const [lapCount, setLapCount] = useState(1);
  const [totalLaps, setTotalLaps] = useState(3);
  const [lapHistory, setLapHistory] = useState<number[]>([]);
  const [currentLapTime, setCurrentLapTime] = useState(0);
  const [lastLapTime, setLastLapTime] = useState<number | null>(null);
  const [pbTime, setPbTime] = useState<number | null>(() => {
    const stored = localStorage.getItem('pit-wall-pb');
    return stored ? parseFloat(stored) : null;
  });
  const [strikes, setStrikes] = useState(0);
  const [speed, setSpeed] = useState(0);
  const [sectors, setSectors] = useState<SectorTimes>({ s1: null, s2: null, s3: null });
  const [isDrsActive, setIsDrsActive] = useState(false);
  const [lights, setLights] = useState(0); // 0 to 5
  const [trackViolation, setTrackViolation] = useState(false);
  const [jumpStart, setJumpStart] = useState(false);
  const [barriersEnabled, setBarriersEnabled] = useState(true);
  const [sessionMode, setSessionMode] = useState<'TRAINING' | 'MULTIPLAYER'>('TRAINING');
  const [ghostCars, setGhostCars] = useState<LapRecord[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  
  const containerRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const racingLineRef = useRef<SVGPathElement>(null);
  const carRef = useRef({ x: 400, y: 200, angle: 90 });
  const cursorRef = useRef({ x: 400, y: 200 });
  const lastCursorRef = useRef({ x: 400, y: 200 });
  const lapStartTime = useRef(0);
  const animationFrameId = useRef<number>(0);
  const sectorMarkers = useRef({ s1: false, s2: false, lapFinished: false });
  const keysRef = useRef<Set<string>>(new Set());
  const currentTelemetry = useRef<{x: number, y: number, angle: number}[]>([]);
  const telemetryInterval = useRef(0);
  const lastGhostIds = useRef<string[]>([]);

  // Persistence
  useEffect(() => {
    if (pbTime) localStorage.setItem('pit-wall-pb', pbTime.toString());
  }, [pbTime]);

  // Keyboard Listeners
  useEffect(() => {
    const handleDown = (e: KeyboardEvent) => keysRef.current.add(e.key);
    const handleUp = (e: KeyboardEvent) => keysRef.current.delete(e.key);
    window.addEventListener('keydown', handleDown);
    window.addEventListener('keyup', handleUp);
    return () => {
      window.removeEventListener('keydown', handleDown);
      window.removeEventListener('keyup', handleUp);
    };
  }, []);

  // Main Game Loop
  useEffect(() => {
    // Reset car and cursor when track changes
    const start = TRACKS[currentTrackId].startLine;
    carRef.current = { x: start.x, y: start.y, angle: 90 };
    cursorRef.current = { x: start.x, y: start.y };
    lastCursorRef.current = { x: start.x, y: start.y };
    
    const loop = (time: number) => {
      // Keyboard Movement for virtual cursor
      const keys = keysRef.current;
      const moveSpeed = 6; // Further reduced for better control
      const newCursor = { ...cursorRef.current };
      
      if (keys.has('ArrowUp') || keys.has('w')) newCursor.y -= moveSpeed;
      if (keys.has('ArrowDown') || keys.has('s')) newCursor.y += moveSpeed;
      if (keys.has('ArrowLeft') || keys.has('a')) newCursor.x -= moveSpeed;
      if (keys.has('ArrowRight') || keys.has('d')) newCursor.x += moveSpeed;

      // Jump start check
      if (gameState === 'LIGHTS' && lights > 0 && lights <= 5) {
        if (
          keys.has('ArrowUp') || keys.has('w') || 
          keys.has('ArrowDown') || keys.has('s') || 
          keys.has('ArrowLeft') || keys.has('a') || 
          keys.has('ArrowRight') || keys.has('d')
        ) {
          setJumpStart(true);
        }
      }

      // Clamp cursor to container
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        newCursor.x = Math.max(0, Math.min(rect.width, newCursor.x));
        newCursor.y = Math.max(0, Math.min(rect.height, newCursor.y));
      }
      
      cursorRef.current = newCursor;
      
      if (gameState === 'RACING') {
        updateRacing(time);
      } else if (gameState === 'PRE_LAP') {
        updatePreLap();
      }

      lastCursorRef.current = { ...cursorRef.current };
      animationFrameId.current = requestAnimationFrame(loop);
    };
    animationFrameId.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animationFrameId.current);
  }, [gameState, currentTrackId, lights]);

  const updatePreLap = () => {
    const car = carRef.current;
    const cursor = cursorRef.current;
    
    const lastX = car.x;
    const lastY = car.y;

    // Smooth car follow - increased smoothing for better control
    car.x += (cursor.x - car.x) * 0.1;
    car.y += (cursor.y - car.y) * 0.1;

    if (pathRef.current) {
      const closest = findClosestPoint(pathRef.current, car.x, car.y);
      const distToCenter = closest.dist;

      // Barrier Logic (Enhanced Sliding)
      if (barriersEnabled && distToCenter > TRACK_WIDTH / 2) {
        const angleToCenter = Math.atan2(closest.point.y - car.y, closest.point.x - car.x);
        const overshoot = distToCenter - (TRACK_WIDTH / 2);
        car.x += Math.cos(angleToCenter) * overshoot;
        car.y += Math.sin(angleToCenter) * overshoot;
      }

      const dx = cursor.x - car.x;
      const dy = cursor.y - car.y;
      const moveDist = Math.hypot(car.x - lastX, car.y - lastY);
      
      if (moveDist > 0.1) {
        const targetAngle = Math.atan2(dy, dx) * (180 / Math.PI) + 90;
        const rotSpeed = Math.min(0.15, 0.05 + moveDist * 0.02);
        car.angle = lerpAngle(car.angle, targetAngle, rotSpeed);
      }
    }

    const startPoint = TRACKS[currentTrackId].startLine;
    const distToStart = Math.hypot(car.x - startPoint.x, car.y - startPoint.y);
    if (distToStart < 50) {
      setGameState('LIGHTS');
      startLights();
    }
  };

  const startLights = () => {
    let count = 0;
    setJumpStart(false);
    currentTelemetry.current = [];
    telemetryInterval.current = 0;
    
    // Fetch 3 random ghost cars if in multiplayer, avoiding repeats
    if (sessionMode === 'MULTIPLAYER' && supabase) {
      supabase
        .from('laps')
        .select('id, driver_name, team_id, track_id, lap_time, telemetry')
        .eq('track_id', currentTrackId)
        .order('created_at', { ascending: false }) // Get recent laps for variety
        .limit(30) // Pool of 30 recent laps
        .then(({ data }) => {
          if (data && data.length > 0) {
            // Filter out ghosts we just saw
            let pool = data.filter(lap => !lastGhostIds.current.includes(lap.id));
            
            // If the pool is too small after filtering, use the whole data
            if (pool.length < 3) pool = data;

            // Pick 3 random ghosts from the pool
            const shuffled = [...pool].sort(() => 0.5 - Math.random());
            const selected = shuffled.slice(0, 3);
            
            setGhostCars(selected);
            lastGhostIds.current = selected.map(g => g.id);
          }
        });
    }

    const interval = setInterval(() => {
      count++;
      setLights(count);
      if (count === 5) {
        clearInterval(interval);
        setTimeout(() => {
          setLights(-1);
          setGameState('RACING');
          
          // CRITICAL: Sync cursor and lastCursor to car position to prevent the "shoot off" effect
          const car = carRef.current;
          cursorRef.current = { x: car.x, y: car.y };
          lastCursorRef.current = { x: car.x, y: car.y };
          
          lapStartTime.current = performance.now();
          setStrikes(0);
          setSpeed(0);
          setSectors({ s1: null, s2: null, s3: null });
          sectorMarkers.current = { s1: false, s2: false, lapFinished: false };
        }, 1000);
      }
    }, 1000);
  };

  const updateRacing = (time: number) => {
    const car = carRef.current;
    const cursor = cursorRef.current;
    const lastCursor = lastCursorRef.current;

    const elapsed = (time - lapStartTime.current) / 1000;
    setCurrentLapTime(elapsed);

    // Speed calculation
    const cursorVel = Math.hypot(cursor.x - lastCursor.x, cursor.y - lastCursor.y);
    const targetSpeed = Math.min(260, cursorVel * 16); 
    setSpeed(prev => prev + (targetSpeed - prev) * 0.035);

    // Car physics
    const drag = 0.055;
    const prevPos = { x: car.x, y: car.y };
    car.x += (cursor.x - car.x) * drag;
    car.y += (cursor.y - car.y) * drag;

    // Movement speed for rotation logic
    const moveDist = Math.hypot(car.x - prevPos.x, car.y - prevPos.y);

    // Record Telemetry (every ~3 frames for efficiency)
    telemetryInterval.current++;
    if (telemetryInterval.current % 3 === 0) {
      currentTelemetry.current.push({ x: car.x, y: car.y, angle: car.angle });
    }

    const dx = cursor.x - car.x;
    const dy = cursor.y - car.y;
    
    // Only update rotation if car is actually moving significantly to prevent jitter
    if (moveDist > 0.5) {
      const targetAngle = Math.atan2(dy, dx) * (180 / Math.PI) + 90;
      // Rotation speed is proportional to movement to avoid wild spinning when slow
      const rotSpeed = Math.min(0.1, 0.02 + moveDist * 0.01);
      car.angle = lerpAngle(car.angle, targetAngle, rotSpeed);
    }

    // Track logic
    if (pathRef.current && racingLineRef.current) {
      const closest = findClosestPoint(pathRef.current, car.x, car.y);
      const distToCenter = closest.dist;

      if (distToCenter > TRACK_LIMIT_THRESHOLD) {
        if (!trackViolation) {
          setTrackViolation(true);
          setStrikes(s => s + 1);
          setTimeout(() => setTrackViolation(false), 400);
        }
      }

      // Barrier Logic (Enhanced Sliding)
      if (barriersEnabled && distToCenter > TRACK_WIDTH / 2) {
        const angleToCenter = Math.atan2(closest.point.y - car.y, closest.point.x - car.x);
        const overshoot = distToCenter - (TRACK_WIDTH / 2);
        
        // Push back to track
        car.x += Math.cos(angleToCenter) * overshoot;
        car.y += Math.sin(angleToCenter) * overshoot;
        
        // Friction when hitting barriers for a more natural feel
        cursorRef.current.x -= (cursor.x - car.x) * 0.15;
        cursorRef.current.y -= (cursor.y - car.y) * 0.15;
      }

      const racingLineResult = findClosestPoint(racingLineRef.current, car.x, car.y);
      setIsDrsActive(racingLineResult.dist < RACING_LINE_DRS_THRESHOLD);

      const progress = closest.u; 
      handleProgression(progress, elapsed);
    }

    lastCursorRef.current = { ...cursor };
  };

  const handleProgression = (u: number, time: number) => {
    if (u > 0.33 && u < 0.4 && !sectorMarkers.current.s1) {
      setSectors(prev => ({ ...prev, s1: time }));
      sectorMarkers.current.s1 = true;
    } else if (u > 0.66 && u < 0.7 && !sectorMarkers.current.s2) {
      setSectors(prev => ({ ...prev, s2: time }));
      sectorMarkers.current.s2 = true;
    } else if (u > 0.95 && sectorMarkers.current.s2 && !sectorMarkers.current.lapFinished) {
      sectorMarkers.current.lapFinished = true; // Lock the finish line
      finishLap(time);
    }
  };

  const finishLap = async (time: number) => {
    const currentLapDuration = time; // time is already elapsed from lapStartTime
    
    const newHistory = [...lapHistory, currentLapDuration];
    setLapHistory(newHistory);

    if (!pbTime || currentLapDuration < pbTime) {
      setPbTime(currentLapDuration);
    }

    // Capture telemetry now before it potentially gets cleared or mixed with next lap
    const telemetryToUpload = [...currentTelemetry.current];

    // Reset sectors immediately for next lap visibility (even if upload is pending)
    if (lapCount < totalLaps) {
      setLapCount(prev => prev + 1);
      lapStartTime.current = performance.now();
      setSectors({ s1: null, s2: null, s3: null });
      sectorMarkers.current = { s1: false, s2: false, lapFinished: false };
      currentTelemetry.current = [];
    } else {
      setGameState('FINISHED');
      setLastLapTime(currentLapDuration);
    }

    // Upload lap to Supabase if multiplayer (async in background)
    if (sessionMode === 'MULTIPLAYER' && supabase) {
      setIsSyncing(true);
      try {
        await supabase.from('laps').insert({
          driver_name: driverName,
          team_id: teamId,
          track_id: currentTrackId,
          lap_time: currentLapDuration,
          telemetry: telemetryToUpload
        });
      } catch (e) {
        console.error("Failed to upload lap", e);
      } finally {
        setIsSyncing(false);
      }
    }
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    cursorRef.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  // --- Helpers ---
  const lerpAngle = (a: number, b: number, t: number) => {
    const d = b - a;
    const ad = Math.abs(d);
    if (ad > 180) {
      const s = Math.sign(d);
      return a + (d - s * 360) * t;
    }
    return a + d * t;
  };

  const findClosestPoint = (path: SVGPathElement, x: number, y: number) => {
    const length = path.getTotalLength();
    let bestDist = Infinity;
    let bestU = 0;
    
    // First pass: rough scan with 150 samples
    const samples = 150;
    for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const p = path.getPointAtLength(u * length);
        const d = (x - p.x)**2 + (y - p.y)**2;
        if (d < bestDist) {
            bestDist = d;
            bestU = u;
        }
    }
    
    // Second pass: fine-tune around bestU with higher precision
    const fineSamples = 20;
    const range = 1 / samples;
    const startU = Math.max(0, bestU - range);
    const endU = Math.min(1, bestU + range);
    
    for (let i = 0; i <= fineSamples; i++) {
        const u = startU + (i / fineSamples) * (endU - startU);
        const p = path.getPointAtLength(u * length);
        const d = (x - p.x)**2 + (y - p.y)**2;
        if (d < bestDist) {
            bestDist = d;
            bestU = u;
        }
    }

    const finalPoint = path.getPointAtLength(bestU * length);
    return { point: finalPoint, dist: Math.sqrt(bestDist), u: bestU };
  };

  const formatTime = (t: number | null) => {
    if (t === null) return '--.---';
    const mins = Math.floor(t / 60);
    const secs = (t % 60).toFixed(3);
    return `${mins}:${secs.padStart(6, '0')}`;
  };

  return (
    <div 
      ref={containerRef}
      className="relative w-full h-screen overflow-hidden bg-paper font-mono select-none"
    >
      {/* Ticker */}
      <div className="ticker fixed top-0 left-0 w-full z-50 overflow-hidden">
        <div className="flex items-center gap-6 whitespace-nowrap w-full animate-marquee">
          <span className="flex items-center gap-2 text-accent font-bold shrink-0">
            <div className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse-dot" />
            LIVE
          </span>
          <span className="text-[11px] tracking-widest tabular uppercase shrink-0">
            LAP {lapCount.toString().padStart(2, '0')}/{totalLaps.toString().padStart(2, '0')} ◆ 
            S1 {formatTime(sectors.s1)} ◆ 
            S2 {formatTime(sectors.s2)} ◆ 
            PB <span className="text-[#C9A227]">{formatTime(pbTime)}</span> ◆ 
            TRACK {TRACKS[currentTrackId].name} ◆
            DRIVER {driverName.toUpperCase()} ◆
            TEAM {TEAMS[teamId].name} ◆
          </span>
          {/* Loop repeat */}
          <span className="text-[11px] tracking-widest tabular uppercase shrink-0">
            LAP {lapCount.toString().padStart(2, '0')}/{totalLaps.toString().padStart(2, '0')} ◆ 
            S1 {formatTime(sectors.s1)} ◆ 
            S2 {formatTime(sectors.s2)} ◆ 
            PB <span className="text-[#C9A227]">{formatTime(pbTime)}</span> ◆ 
            TRACK {TRACKS[currentTrackId].name} ◆
            DRIVER {driverName.toUpperCase()} ◆
            TEAM {TEAMS[teamId].name} ◆
          </span>
        </div>
        <div className="ml-auto opacity-70 bg-paper/5 pl-4 backdrop-blur-sm shrink-0 h-full flex items-center pr-6">
          {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })} / {(new Date().getHours() + 2) % 24}:42 GMT
        </div>
      </div>

      {/* Header Band */}
      <div className="header fixed top-[44px] left-0 w-full bg-paper z-40">
        <div>
          <div className="label-mono mb-1">EDITION 04 · ROUND 04</div>
          <h1 className="font-serif italic text-4xl text-ink">Pit Wall · <span className="text-accent underline decoration-hairline underline-offset-8">Hot Lap</span></h1>
        </div>
        <div className="font-serif italic text-6xl text-ink/10 tabular font-bold">
          Lap {lapCount.toString().padStart(2, '0')}/05
        </div>
      </div>

      {/* Playing Field */}
      <div className="relative w-full flex-grow flex items-center justify-center p-20 min-h-screen pt-[164px]">
        {trackViolation && (
          <div className="absolute inset-0 bg-accent/5 pointer-events-none transition-opacity duration-300" />
        )}
        
        <svg 
          viewBox="0 0 1000 800" 
          className="w-full max-w-5xl h-auto drop-shadow-sm"
        >
          <path
            ref={pathRef}
            d={TRACKS[currentTrackId].path}
            fill="none"
            stroke="#3E3E42"
            strokeWidth={TRACK_WIDTH}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {barriersEnabled && (
            <path
              d={TRACKS[currentTrackId].path}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={TRACK_WIDTH + 6}
              strokeOpacity="0.1"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          <path
            d={TRACKS[currentTrackId].path}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1"
            opacity="0.1"
            strokeDasharray="4 8"
          />
          <path
            ref={racingLineRef}
            d={TRACKS[currentTrackId].path}
            fill="none"
            stroke="#E5242B"
            strokeWidth="2"
            strokeDasharray="10 15"
            className={isDrsActive ? 'track-glow' : ''}
            opacity={isDrsActive ? 0.8 : 0.3}
            style={{ strokeDashoffset: -speed * 0.1 }}
          />

          {/* Start / Finish */}
          <g transform={`translate(${TRACKS[currentTrackId].startLine.x}, ${TRACKS[currentTrackId].startLine.y})`}>
            {gameState === 'PRE_LAP' && (
              <circle r="30" fill="none" stroke="#E5242B" strokeWidth="2" className="animate-pulse">
                <animate attributeName="r" values="25;35;25" dur="1.5s" repeatCount="indefinite" />
              </circle>
            )}
            <rect x="-2" y="-30" width="4" height="60" fill="#E5242B" />
            <text x="8" y="-8" className="text-[10px] fill-ink-3 tracking-widest font-bold uppercase">START / FINISH</text>
          </g>

          {/* Lights Countdown */}
          {gameState === 'LIGHTS' && (
            <g transform="translate(500, 300)">
              {lights > 0 && lights <= 5 && [0, 1, 2, 3, 4].map(i => (
                <circle 
                  key={i} 
                  cx={(i - 2) * 50} 
                  cy="0" 
                  r="12" 
                  fill={i < lights ? (jumpStart ? '#ffaa00' : '#E5242B') : '#eeeeee'} 
                  className="transition-colors duration-300"
                />
              ))}
              {jumpStart && (
                <g transform="translate(0, 70)">
                  <rect x="-150" y="-25" width="300" height="50" rx="10" fill="#000" fillOpacity="0.6" stroke="#fbbf24" strokeWidth="2" />
                  <text 
                    textAnchor="middle" 
                    dy="10"
                    className="fill-amber font-mono font-bold text-2xl animate-pulse uppercase tracking-[0.1em]"
                  >
                    False Start / Predčasný štart!
                  </text>
                  <text 
                    y="40"
                    textAnchor="middle" 
                    className="fill-white/60 font-mono text-xs uppercase"
                  >
                    Wait for Green / Čakajte na zelenú
                  </text>
                </g>
              )}
            </g>
          )}

          {/* Car */}
          <Car x={carRef.current.x} y={carRef.current.y} angle={carRef.current.angle} color={TEAMS[teamId].color} />

          {/* Ghost Cars */}
          {gameState === 'RACING' && ghostCars.map((ghost, idx) => {
            // Find appropriate frame in telemetry
            // We record every 3 frames (~50ms)
            // But game loop runs at 60fps.
            // currentTelemetry is 20 points per second.
            // Racing time is currentLapTime.
            const frameIdx = Math.floor(currentLapTime * 20);
            const pos = ghost.telemetry[frameIdx];
            if (!pos) return null;
            return (
              <g key={ghost.id || idx} opacity={0.3}>
                <Car x={pos.x} y={pos.y} angle={pos.angle} color={TEAMS[ghost.team_id]?.color || '#fff'} />
                <text x={pos.x} y={pos.y - 40} textAnchor="middle" className="text-[12px] fill-white font-mono opacity-60 uppercase">{ghost.driver_name}</text>
              </g>
            );
          })}
        </svg>

        {isSyncing && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[200] bg-accent text-white px-4 py-1 rounded-full text-[10px] font-mono font-bold animate-pulse uppercase tracking-[0.2em] shadow-lg">
            Uploading Session Data...
          </div>
        )}

        {gameState === 'SETUP' && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-[60] bg-paper/95 backdrop-blur-md flex flex-col items-center justify-center p-4 overflow-y-auto cursor-default"
          >
            <div className="max-w-5xl w-full bg-paper border border-hairline shadow-2xl flex flex-col max-h-[95vh] overflow-hidden">
              {/* Content Area */}
              <div className="flex-grow overflow-y-auto p-8 custom-scrollbar">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
                  {/* Column 1: Identity & Tracks */}
                  <div className="lg:col-span-7 space-y-10">
                    <div>
                      <div className="label-mono">01 — DRIVER IDENTITY</div>
                      <input 
                        type="text" 
                        value={driverName}
                        onChange={(e) => setDriverName(e.target.value.slice(0, 15))}
                        placeholder="ENTER SURNAME"
                        className="bg-transparent border-b-2 border-ink text-4xl font-serif italic w-full py-2 focus:outline-none focus:border-accent transition-colors uppercase"
                      />
                    </div>

                    <div>
                      <div className="label-mono">02 — SELECT TRACK</div>
                      <div className="grid grid-cols-1 gap-3">
                        {Object.entries(TRACKS).map(([id, track]) => (
                          <button 
                            key={id}
                            onClick={() => setCurrentTrackId(id)}
                            className={`text-left group transition-all flex items-center justify-between px-4 py-3 border ${currentTrackId === id ? 'border-accent bg-accent/5 ring-1 ring-accent/20' : 'border-hairline opacity-60 hover:opacity-100'}`}
                          >
                            <div className="flex-grow">
                              <div className="flex items-baseline gap-4">
                                <span className={`text-xl font-serif italic uppercase leading-none ${currentTrackId === id ? 'text-accent' : ''}`}>{track.name}</span>
                                {currentTrackId === id && <span className="text-[10px] font-mono font-bold text-accent uppercase animate-pulse">LIVE</span>}
                              </div>
                            </div>
                            <div className="w-16 h-10 shrink-0">
                              <svg viewBox="0 0 1000 800" className="w-full h-full">
                                <path d={track.path} fill="none" stroke={currentTrackId === id ? "#E5242B" : "#2B2B2F"} strokeWidth="60" strokeLinejoin="round" />
                              </svg>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Column 2: Constructor & Laps */}
                  <div className="lg:col-span-5 border-l border-hairline lg:pl-10 flex flex-col">
                    <div className="flex-grow space-y-8">
                      <div>
                        <div className="label-mono">03 — CONSTRUCTOR</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                          {Object.entries(TEAMS).map(([id, team]) => (
                            <button 
                              key={id}
                              onClick={() => setTeamId(id)}
                              className={`text-left px-4 py-2 border transition-all flex items-center gap-4 ${teamId === id ? 'border-accent bg-accent/5' : 'border-hairline hover:border-ink-2'}`}
                            >
                              <div className="w-4 h-4 shrink-0" style={{ backgroundColor: team.color }} />
                              <div className="text-[10px] font-mono font-bold leading-tight uppercase tracking-wider">{team.name}</div>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="label-mono">04 — SESSION LENGTH</div>
                        <div className="flex gap-2">
                          {[1, 3, 5, 10].map(n => (
                            <button 
                              key={n}
                              onClick={() => setTotalLaps(n)}
                              className={`flex-1 py-3 border font-serif italic text-xl transition-all ${totalLaps === n ? 'border-accent bg-accent/5 text-accent ring-1 ring-accent/20' : 'border-hairline opacity-60 hover:opacity-100 uppercase'}`}
                            >
                              {n} {n === 1 ? 'LAP' : 'LAPS'}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="pt-6 border-t border-hairline mt-8">
                      <div className="label-mono mb-4 text-accent">05 — SESSION MODE</div>
                      <div className="grid grid-cols-2 gap-4 mb-8">
                        <button 
                          onClick={() => setSessionMode('TRAINING')}
                          className={`p-4 border transition-all text-left ${sessionMode === 'TRAINING' ? 'border-accent bg-accent/5' : 'border-hairline opacity-60'}`}
                        >
                          <div className="text-xs font-bold uppercase tracking-widest mb-1">Single Player</div>
                          <div className="font-serif italic text-lg">TRAINING</div>
                        </button>
                        <button 
                          onClick={() => setSessionMode('MULTIPLAYER')}
                          className={`p-4 border transition-all text-left ${sessionMode === 'MULTIPLAYER' ? 'border-accent bg-accent/5' : 'border-hairline opacity-60'}`}
                        >
                          <div className="text-xs font-bold uppercase tracking-widest mb-1">Async Multiplayer</div>
                          <div className="font-serif italic text-lg">GHOST CHALLENGE</div>
                        </button>
                      </div>

                      <div className="label-mono mb-4 text-accent">06 — CONTROLS</div>
                      <div className="flex items-center gap-6">
                        <div className="flex gap-1">
                          {['W','A','S','D'].map(k => (
                            <div key={k} className="w-6 h-6 border border-ink/20 flex items-center justify-center text-[10px] font-bold">{k}</div>
                          ))}
                        </div>
                        <span className="text-[10px] font-bold opacity-40">OR</span>
                        <div className="flex gap-1">
                          {['↑','←','↓','→'].map(k => (
                            <div key={k} className="w-6 h-6 border border-ink/20 flex items-center justify-center text-[10px] font-bold">{k}</div>
                          ))}
                        </div>
                      </div>
                      <p className="text-[9px] mt-4 opacity-50 leading-relaxed uppercase tracking-widest">
                        MOUSE CONTROL DISABLED.<br/>
                        USE KEYBOARD FOR PRECISION.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Bar: Action */}
              <div className="p-6 border-t border-hairline bg-paper flex flex-col sm:flex-row justify-between items-center gap-4 shrink-0">
                <div className="text-center sm:text-left">
                  <div className="text-[9px] font-mono font-bold text-ink-3 tracking-[0.2em] uppercase">READY TO INITIALIZE AS</div>
                  <div className="font-serif italic text-lg">{driverName.toUpperCase()} · <span className="text-accent">{TEAMS[teamId].name}</span></div>
                </div>
                <button 
                  onClick={() => {
                    const start = TRACKS[currentTrackId].startLine;
                    // Start the car 300px away from the grid to allow the "Bring it to the grid" phase
                    const startOffset = 300; 
                    const initialX = start.x - startOffset;
                    const initialY = start.y;
                    
                    cursorRef.current = { x: initialX, y: initialY };
                    lastCursorRef.current = { x: initialX, y: initialY };
                    carRef.current = { x: initialX, y: initialY, angle: 90 };
                    
                    setGameState('PRE_LAP');
                    setLapCount(1);
                    setLapHistory([]);
                    sectorMarkers.current = { s1: false, s2: false, lapFinished: false };
                  }}
                  className="btn-editorial text-2xl w-full sm:w-auto px-10"
                >
                  ▸ INITIALIZE SESSION
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {/* HUD */}
        <div className="absolute bottom-10 left-10 w-64">
          <div className="flex justify-between items-end border-b border-accent pb-1 mb-4">
            <span className="label-mono border-none p-0 opacity-40">LAP</span>
            <span className="text-3xl font-serif italic text-accent leading-none">
              {lapCount} <span className="text-[10px] font-mono not-italic text-ink opacity-30">/ {totalLaps}</span>
            </span>
          </div>

          <div className="label-mono border-none p-0 opacity-40">LAP TIME</div>
          <div className="big-data leading-none">
            {formatTime(currentLapTime)}
          </div>

          {/* Opponents List */}
          {sessionMode === 'MULTIPLAYER' && ghostCars.length > 0 && (
            <div className="mt-8 pt-4 border-t border-hairline/10">
              <div className="label-mono mb-2 text-[10px] opacity-40">OPPONENTS</div>
              <div className="space-y-2">
                {ghostCars.map((ghost, idx) => (
                  <div key={ghost.id || idx} className="flex items-center gap-3">
                    <div className="w-1 h-3" style={{ backgroundColor: TEAMS[ghost.team_id]?.color || '#fff' }} />
                    <div className="flex flex-col">
                      <span className="text-[11px] font-mono font-bold leading-tight uppercase">{ghost.driver_name}</span>
                      <span className="text-[9px] opacity-40 tabular uppercase tracking-tighter">
                         {TEAMS[ghost.team_id]?.name} — {formatTime(ghost.lap_time)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="w-16 h-[1px] bg-accent mt-6" />
          {pbTime && (
            <div className={`mt-2 tabular text-sm font-bold ${currentLapTime < pbTime ? 'text-green' : 'text-amber'}`}>
              Δ {currentLapTime < pbTime ? '-' : '+'}{(Math.abs(currentLapTime - pbTime)).toFixed(3)}
            </div>
          )}
        </div>

        <div className="absolute bottom-10 right-10 text-right">
          <div className="label-mono border-none pt-0 inline-block">SECTOR SPLITS</div>
          <div className="flex flex-col">
            {[
              { id: 'S1', time: sectors.s1, color: 'purple' },
              { id: 'S2', time: sectors.s2, color: 'green' },
              { id: 'S3', time: null, color: 'none' }
            ].map(s => (
              <div key={s.id} className="sector-row justify-end">
                 <span>{s.id} {formatTime(s.time)}</span>
                <div className={`sector-bar ${s.time ? s.color : ''}`} />
              </div>
            ))}
          </div>
        </div>

        <div className="absolute top-10 right-10 text-right">
          <div className="label-mono">VELOCITY</div>
          <div className="big-data text-5xl">
            {Math.round(speed)}
            <span className="text-sm font-mono not-italic ml-2 text-ink-3 font-bold uppercase tracking-widest">KM/H</span>
          </div>
        </div>

        <div className="absolute top-10 left-10">
          <div className={`drs-chip transition-colors duration-300 ${isDrsActive ? 'active' : 'opacity-20'}`}>
            DRS
          </div>
        </div>

        {gameState === 'PRE_LAP' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center p-12 rounded-[2rem] bg-white/5 backdrop-blur-2xl border border-white/10 shadow-[0_8px_32px_0_rgba(0,0,0,0.1)] -translate-y-4 relative overflow-hidden"
            >
              {/* Subtle glass reflection effect */}
              <div className="absolute inset-0 bg-gradient-to-br from-white/10 to-transparent pointer-none" />
              
              <div className="relative z-10 flex flex-col items-center">
                <motion.h2 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="font-serif italic text-5xl md:text-6xl text-ink mb-1 drop-shadow-sm"
                >
                  Bring it to the grid.
                </motion.h2>
                <motion.p 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.5 }}
                  transition={{ delay: 0.4 }}
                  className="text-[8px] tracking-[0.5em] uppercase font-bold mb-6"
                >
                  ENGINE WARM · 1.6L V6 HYBRID · MGU-K ARMED
                </motion.p>
                
                <div className="flex flex-col gap-6 mb-8 w-full max-w-xs">
                  <div className="flex justify-between items-center bg-white/5 border border-white/10 p-4 rounded-xl">
                    <div className="text-left">
                      <div className="text-[9px] font-bold opacity-40 uppercase tracking-widest mb-1">STABILITY ASSIST</div>
                      <div className="text-xs font-bold uppercase">Track Barrier Walls</div>
                    </div>
                    <button 
                      onClick={() => setBarriersEnabled(!barriersEnabled)}
                      className={`w-12 h-6 rounded-full relative transition-colors duration-300 pointer-events-auto ${barriersEnabled ? 'bg-accent' : 'bg-white/10'}`}
                    >
                      <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all duration-300 ${barriersEnabled ? 'left-7' : 'left-1'}`} />
                    </button>
                  </div>

                  <div className="flex flex-col items-center gap-3">
                    <div className="text-[8px] font-bold opacity-30 uppercase tracking-[0.3em]">Manual Drive</div>
                    <div className="flex justify-center gap-2">
                      {['↑','←','↓','→'].map(k => (
                        <div key={k} className="w-8 h-8 border border-white/20 flex items-center justify-center text-xs font-bold bg-white/5 rounded-md text-ink shadow-sm">{k}</div>
                      ))}
                    </div>
                  </div>
                </div>

                <motion.button
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.6 }}
                  onClick={() => {
                    const start = TRACKS[currentTrackId].startLine;
                    cursorRef.current = { x: start.x, y: start.y };
                    lastCursorRef.current = { x: start.x, y: start.y };
                    carRef.current = { x: start.x, y: start.y, angle: 90 };
                    setGameState('LIGHTS');
                    startLights();
                  }}
                  className="btn-editorial pointer-events-auto text-[10px] py-1.5 px-6 bg-ink text-paper hover:bg-accent transition-all ring-1 ring-white/20"
                >
                  ▸ ENGAGE CLUTCH
                </motion.button>
              </div>
            </motion.div>
          </div>
        )}
      </div>

      {/* Results */}
      <AnimatePresence>
        {gameState === 'FINISHED' && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-paper/95 backdrop-blur-lg flex flex-col items-center justify-center p-8 overflow-y-auto cursor-default"
          >
            <div className="max-w-2xl w-full bg-paper p-10 border border-hairline shadow-2xl">
              <div className="text-[10px] tracking-[0.4em] text-ink-3 font-bold mb-4 uppercase text-center">SESSION SUMMARY</div>
              <div className="flex flex-col mb-8 items-center">
                <span className="font-serif italic text-3xl leading-tight">{driverName.toUpperCase()}</span>
                <span className="label-mono opacity-50 border-none pt-0 inline-block text-[10px]">{TEAMS[teamId].name}</span>
              </div>
              
              <div className="mb-10 text-center">
                <div className="text-[8px] tracking-widest text-ink-3 font-bold mb-2 uppercase">BEST SESSION LAP</div>
                <h1 className="font-serif italic text-7xl tracking-tighter tabular">
                  {formatTime(Math.min(...lapHistory))}
                </h1>
              </div>

              <div className="max-h-48 overflow-y-auto mb-10 custom-scrollbar pr-4">
                <div className="label-mono mb-4">LAP TIMES</div>
                <div className="space-y-2">
                  {lapHistory.map((time, i) => (
                    <div key={i} className="flex justify-between items-baseline border-b border-hairline py-2">
                      <span className="text-[10px] font-mono opacity-40 uppercase tracking-widest">LAP {i + 1}</span>
                      <span className={`text-xl tabular ${time === Math.min(...lapHistory) ? 'text-accent font-bold' : ''}`}>
                        {formatTime(time)}
                        {time === Math.min(...lapHistory) && <span className="text-[8px] ml-2 tracking-widest uppercase">PB</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              
              <p className="font-serif italic text-xl text-ink-2 mb-10 border-l-4 border-accent pl-8 py-1 text-center max-w-sm mx-auto">
                {strikes === 0 ? "Clean sheet. Precision driving." : "Track limits cost you time."}
              </p>
              
              <div className="grid grid-cols-3 gap-6 py-8 border-y border-hairline mb-10">
                {[
                  { label: 'SECTOR 1', time: sectors.s1, bar: 'bg-purple' },
                  { label: 'SECTOR 2', time: sectors.s2, bar: 'bg-green' },
                  { label: 'TOP SPEED', time: `${Math.round(speed)} KM/H`, bar: 'bg-accent' }
                ].map(item => (
                  <div key={item.label} className="text-center">
                    <div className="text-[8px] tracking-widest text-ink-3 font-bold mb-2 uppercase">{item.label}</div>
                    <div className="text-xl tabular mb-2">{typeof item.time === 'number' ? formatTime(item.time) : item.time}</div>
                    <div className={`h-1 w-full ${item.bar}`} />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap justify-center gap-6">
                <button 
                  onClick={() => {
                    setGameState('PRE_LAP');
                    setLapCount(1);
                    setLapHistory([]);
                    sectorMarkers.current = { s1: false, s2: false, lapFinished: false };
                  }}
                  className="btn-editorial text-sm"
                >
                  ▸ ANOTHER SESSION
                </button>
                <div className="h-4 w-[1px] bg-hairline self-center" />
                <button 
                  onClick={() => setGameState('SETUP')}
                  className="btn-editorial opacity-60 hover:opacity-100 text-sm"
                >
                  ▸ CHANGE IDENTITY
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <CursorTrail />
    </div>
  );
}

function Car({ x, y, angle, color }: { x: number, y: number, angle: number, color: string }) {
  return (
    <g transform={`translate(${x}, ${y}) rotate(${angle})`}>
      <path d="M-8,15 L8,15 L6,-30 L-6,-30 Z" fill={color} />
      <rect x="-18" y="-32" width="36" height="4" fill="#0A0A0B" />
      <rect x="-16" y="15" width="32" height="4" fill="#0A0A0B" />
      <rect x="-20" y="-25" width="6" height="12" rx="2" fill="#0A0A0B" />
      <rect x="14" y="-25" width="6" height="12" rx="2" fill="#0A0A0B" />
      <rect x="-21" y="8" width="8" height="14" rx="2" fill="#0A0A0B" />
      <rect x="13" y="8" width="8" height="14" rx="2" fill="#0A0A0B" />
      <circle cx="0" cy="-8" r="3" fill="#0A0A0B" />
      <path d="M-4,-15 Q0,-20 4,-15" fill="none" stroke="#0A0A0B" strokeWidth="1" />
      <line x1="0" y1="-30" x2="0" y2="-10" stroke="#F4F1EB" strokeWidth="0.5" />
      <rect x="-5" y="0" width="4" height="4" fill="#0A0A0B" />
      <text x="-4" y="3" fontSize="3" fill="#F4F1EB" fontWeight="bold">44</text>
    </g>
  );
}

function CursorTrail() {
  return null;
}
