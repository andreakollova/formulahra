/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';

// --- Constants & Config ---
const TRACK_WIDTH = 56;
const TRACK_LIMIT_THRESHOLD = TRACK_WIDTH / 2 + 5; 
const RACING_LINE_DRS_THRESHOLD = 15; 
const FPS = 60;

const TRACKS: Record<string, { name: string, path: string, startLine: { x: number, y: number }, description: string }> = {
  MONZA: {
    name: 'MONZA',
    description: 'The Temple of Speed. High velocity, heavy braking.',
    path: "M 200,100 L 750,100 C 850,100 900,150 900,250 C 900,350 850,400 750,400 L 600,400 C 580,400 570,410 570,430 L 570,460 C 570,480 560,490 540,490 L 400,490 C 380,490 370,480 370,460 L 370,430 C 370,410 360,400 340,400 L 200,400 C 120,400 100,350 100,250 L 100,150 C 100,110 140,100 200,100 Z",
    startLine: { x: 200, y: 100 },
  },
  SPA: {
    name: 'SPA-FRANCORCHAMPS',
    description: 'The Ardennes forest. Legendary flow and elevation.',
    path: "M 300,100 L 600,100 C 750,100 850,150 850,300 C 850,450 700,550 500,550 C 400,550 350,500 300,450 C 250,400 200,450 150,550 C 50,650 50,400 50,300 C 50,150 150,100 300,100 Z",
    startLine: { x: 300, y: 100 },
  },
  SUZUKA: {
    name: 'SUZUKA',
    description: 'Precision S-curves and a technical crossover.',
    path: "M 400,150 L 700,150 C 850,150 900,250 900,400 C 900,550 800,650 600,650 C 500,650 450,600 400,550 C 350,500 300,500 250,550 C 150,650 50,600 50,450 C 50,300 150,150 300,150 L 400,150 Z",
    startLine: { x: 400, y: 150 },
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
  
  const containerRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const racingLineRef = useRef<SVGPathElement>(null);
  const carRef = useRef({ x: 400, y: 200, angle: 90 });
  const cursorRef = useRef({ x: 400, y: 200 });
  const lastCursorRef = useRef({ x: 400, y: 200 });
  const lapStartTime = useRef(0);
  const animationFrameId = useRef<number>(0);
  const sectorMarkers = useRef({ s1: false, s2: false });

  // Persistence
  useEffect(() => {
    if (pbTime) localStorage.setItem('pit-wall-pb', pbTime.toString());
  }, [pbTime]);

  // Main Game Loop
  useEffect(() => {
    const loop = (time: number) => {
      if (gameState === 'RACING') {
        updateRacing(time);
      } else if (gameState === 'PRE_LAP') {
        updatePreLap();
      }
      animationFrameId.current = requestAnimationFrame(loop);
    };
    animationFrameId.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animationFrameId.current);
  }, [gameState]);

  const updatePreLap = () => {
    const car = carRef.current;
    const cursor = cursorRef.current;
    
    // Smooth car follow
    car.x += (cursor.x - car.x) * 0.15;
    car.y += (cursor.y - car.y) * 0.15;

    const dx = cursor.x - car.x;
    const dy = cursor.y - car.y;
    if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1) {
      const targetAngle = Math.atan2(dy, dx) * (180 / Math.PI) + 90;
      car.angle = lerpAngle(car.angle, targetAngle, 0.2);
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
    const interval = setInterval(() => {
      count++;
      setLights(count);
      if (count === 5) {
        clearInterval(interval);
        setTimeout(() => {
          setLights(-1);
          setGameState('RACING');
          lapStartTime.current = performance.now();
          setStrikes(0);
          setSectors({ s1: null, s2: null, s3: null });
          sectorMarkers.current = { s1: false, s2: false };
        }, 700);
      }
    }, 700);
  };

  const updateRacing = (time: number) => {
    const car = carRef.current;
    const cursor = cursorRef.current;
    const lastCursor = lastCursorRef.current;

    const elapsed = (time - lapStartTime.current) / 1000;
    setCurrentLapTime(elapsed);

    // Speed calculation
    const cursorVel = Math.hypot(cursor.x - lastCursor.x, cursor.y - lastCursor.y);
    const targetSpeed = Math.min(340, cursorVel * 25); 
    setSpeed(prev => prev + (targetSpeed - prev) * 0.08);

    // Car physics
    const drag = 0.12;
    car.x += (cursor.x - car.x) * drag;
    car.y += (cursor.y - car.y) * drag;

    const dx = cursor.x - car.x;
    const dy = cursor.y - car.y;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      const targetAngle = Math.atan2(dy, dx) * (180 / Math.PI) + 90;
      car.angle = lerpAngle(car.angle, targetAngle, 0.15);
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
    } else if (u > 0.95 && sectorMarkers.current.s2) {
      finishLap(time);
    }
  };

  const finishLap = (time: number) => {
    setGameState('FINISHED');
    setLastLapTime(time);
    if (!pbTime || time < pbTime) {
      setPbTime(time);
    }
    setLapCount(prev => prev + 1);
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
    let bestPoint = { x: 0, y: 0 };
    let bestU = 0;
    
    const samples = 100;
    for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const p = path.getPointAtLength(u * length);
        const d = Math.hypot(x - p.x, y - p.y);
        if (d < bestDist) {
            bestDist = d;
            bestPoint = p;
            bestU = u;
        }
    }
    return { point: bestPoint, dist: bestDist, u: bestU };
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
      className="relative w-full h-screen overflow-hidden bg-paper font-mono select-none cursor-none"
      onMouseMove={onMouseMove}
    >
      {/* Ticker */}
      <div className="ticker fixed top-0 left-0 w-full z-50 overflow-hidden">
        <div className="flex items-center gap-6 whitespace-nowrap w-full animate-marquee">
          <span className="flex items-center gap-2 text-accent font-bold shrink-0">
            <div className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse-dot" />
            LIVE
          </span>
          <span className="text-[11px] tracking-widest tabular uppercase shrink-0">
            LAP {lapCount.toString().padStart(2, '0')}/05 ◆ 
            S1 {formatTime(sectors.s1)} ◆ 
            S2 {formatTime(sectors.s2)} ◆ 
            STR {strikes}/3 ◆ 
            PB <span className="text-[#C9A227]">{formatTime(pbTime)}</span> ◆ 
            TRACK {TRACKS[currentTrackId].name} ◆
            DRIVER {driverName.toUpperCase()} ◆
            TEAM {TEAMS[teamId].name} ◆
          </span>
          {/* Loop repeat */}
          <span className="text-[11px] tracking-widest tabular uppercase shrink-0">
            LAP {lapCount.toString().padStart(2, '0')}/05 ◆ 
            S1 {formatTime(sectors.s1)} ◆ 
            S2 {formatTime(sectors.s2)} ◆ 
            STR {strikes}/3 ◆ 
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
          <path
            d={TRACKS[currentTrackId].path}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.5"
            opacity="0.1"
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
          {lights > 0 && lights <= 5 && gameState === 'LIGHTS' && (
            <g transform="translate(500, 300)">
              {[0, 1, 2, 3, 4].map(i => (
                <circle 
                  key={i} 
                  cx={(i - 2) * 50} 
                  cy="0" 
                  r="12" 
                  fill={i < lights ? '#E5242B' : '#eeeeee'} 
                  className="transition-colors duration-300"
                />
              ))}
            </g>
          )}

          {/* Car */}
          <Car x={carRef.current.x} y={carRef.current.y} angle={carRef.current.angle} color={TEAMS[teamId].color} />
        </svg>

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

                  {/* Column 2: Constructor */}
                  <div className="lg:col-span-5 border-l border-hairline lg:pl-10">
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
                </div>
              </div>

              {/* Bottom Bar: Action */}
              <div className="p-6 border-t border-hairline bg-paper flex flex-col sm:flex-row justify-between items-center gap-4 shrink-0">
                <div className="text-center sm:text-left">
                  <div className="text-[9px] font-mono font-bold text-ink-3 tracking-[0.2em] uppercase">READY TO INITIALIZE AS</div>
                  <div className="font-serif italic text-lg">{driverName.toUpperCase()} · <span className="text-accent">{TEAMS[teamId].name}</span></div>
                </div>
                <button 
                  onClick={() => setGameState('PRE_LAP')}
                  className="btn-editorial text-2xl w-full sm:w-auto px-10"
                >
                  ▸ INITIALIZE SESSION
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {/* HUD */}
        <div className="absolute bottom-10 left-10">
          <div className="label-mono">CURRENT LAP</div>
          <div className="big-data">
            {formatTime(currentLapTime)}
          </div>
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
          <div className="absolute inset-0 flex flex-col items-center justify-start pt-[30vh] pointer-events-none">
            <motion.h2 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="font-serif italic text-6xl text-ink mb-1"
            >
              Bring it to the grid.
            </motion.h2>
            <motion.p 
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.5 }}
              transition={{ delay: 0.4 }}
              className="text-[9px] tracking-[0.4em] uppercase font-bold mb-6"
            >
              MOVE CURSOR · ENGINE WARM · 1.6L V6 HYBRID
            </motion.p>
            <motion.button
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.6 }}
              onClick={() => {
                carRef.current = { ...carRef.current, x: TRACKS[currentTrackId].startLine.x, y: TRACKS[currentTrackId].startLine.y };
                setGameState('LIGHTS');
                startLights();
              }}
              className="btn-editorial pointer-events-auto text-xs py-2"
            >
              ▸ ENGAGE CLUTCH
            </motion.button>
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
              <h1 className="font-serif italic text-8xl tracking-tighter mb-8 tabular text-center">
                {formatTime(lastLapTime)}
              </h1>
              <p className="font-serif italic text-2xl text-ink-2 mb-10 border-l-4 border-accent pl-8 py-1 text-center max-w-sm mx-auto">
                {strikes === 0 ? "Clean sheet." : "Track limits cost you time."}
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
                  onClick={() => setGameState('PRE_LAP')}
                  className="btn-editorial text-sm"
                >
                  ▸ ANOTHER LAP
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
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [trail, setTrail] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const handleMove = (e: MouseEvent) => {
      setPos({ x: e.clientX, y: e.clientY });
    };
    window.addEventListener('mousemove', handleMove);
    return () => window.removeEventListener('mousemove', handleMove);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setTrail(pos);
    }, 80);
    return () => clearTimeout(timer);
  }, [pos]);

  return (
    <>
      <div 
        className="fixed z-[1000] w-1.5 h-1.5 bg-accent rounded-full pointer-events-none"
        style={{ left: pos.x, top: pos.y, transform: 'translate(-50%, -50%)' }}
      />
      <div 
        className="fixed z-[999] w-1.5 h-1.5 bg-accent/20 rounded-full pointer-events-none"
        style={{ left: trail.x, top: trail.y, transform: 'translate(-50%, -50%)' }}
      />
    </>
  );
}
