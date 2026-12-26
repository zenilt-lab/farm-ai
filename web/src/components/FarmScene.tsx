import React, { useEffect, useId, useRef, useState } from 'react';
import { lookOf, type CropLook } from '../cropLooks';
import { TURNS, type Growth } from '../growth';
import type { WorldSky } from '../farm3d/world';
import { skyColors } from '../sky';
import { isUp } from '../sun';

const W = 360;
const H = 215;
const HORIZON = 92;
const FIELD_TOP = 104;
const FIELD_END = 208;
const ROWS = [{ y: 126, size: 0.66 }, { y: 157, size: 0.9 }, { y: 196, size: 1.2 }];

export interface ScenePlot {
  id: number;
  cropId: string;
  growth: Growth;
  /** Name on the sign, when there is more than one piece of land */
  label?: string;
  /** Spoken by screen readers and used as the button name */
  name: string;
  /** Late with water: the plants hang down */
  thirsty?: boolean;
  /** Work is waiting here */
  badge?: 'water' | 'work';
}

export type Sky = Pick<WorldSky, 'sun' | 'rain' | 'cloud' | 'fog'> & { windy: boolean };

export type Cheer = 'water' | 'work' | null;

const mix = (a: string, b: string, k: number) => {
  const p = Math.min(1, Math.max(0, k));
  const n = (s: string, i: number) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(n(a, i) + (n(b, i) - n(a, i)) * p)).join(',')})`;
};
const between = (from: number, to: number, x: number) => Math.min(1, Math.max(0, (x - from) / (to - from)));

function Leaf({ x, y, r, turn, fill }: { x: number; y: number; r: number; turn: number; fill: string }) {
  return <ellipse cx={x} cy={y} rx={r} ry={r * 0.55} fill={fill} transform={`rotate(${turn} ${x} ${y})`} />;
}

/** A plant drawn from its description in cropLooks.ts */
function PlantOf({ look, growth: { part, phase }, size }: { look: CropLook; growth: Growth; size: number }) {
  const flowers = phase === 'flower';
  const fruit = phase === 'fruit' || phase === 'ripe';
  const dry = between(0.8, 1, part);
  const green = mix(look.leaf, '#D8B24A', look.below ? dry * 0.5 : dry * 0.8);
  const fruitColor = mix(look.fruit, look.ripe, between(0.75, 0.95, part));
  const k = size * look.tall;

  if (look.shape === 'grass') {
    return (
      <g transform={`scale(${k})`} strokeLinecap="round">
        {[[-8, -27], [0, -39], [8, -30]].map(([x, y]) => (
          <g key={x}>
            <path d={`M${x * 0.25} 0Q${x * 0.4} ${y * 0.6} ${x} ${y}`} stroke={green} strokeWidth="2.6" fill="none" />
            {(flowers || fruit) && <ellipse cx={x} cy={y - 3} rx="2.8" ry={flowers ? 4.5 : 6.5} fill={flowers ? look.flower : fruitColor} transform={`rotate(${x * 1.5} ${x} ${y})`} />}
          </g>
        ))}
        {[[-7, -15, 40], [7, -18, -40]].map(([x, y, a]) => <Leaf key={x} x={x} y={y} r={8} turn={a} fill={green} />)}
      </g>
    );
  }
  if (look.shape === 'bulb') {
    return (
      <g strokeLinecap="round">
        {fruit && <ellipse cy="1" rx={5.5 * between(0.3, 0.85, part) + 1} ry={4.5 * between(0.3, 0.85, part) + 1} fill={fruitColor} stroke="#00000030" strokeWidth=".6" />}
        <g transform={`scale(${k})`} fill="none">
          {[[-10, -27], [-4, -36], [3, -38], [9, -28]].map(([x, y]) => <path key={x} d={`M${x * 0.2} 0Q${x * 0.3} ${y * 0.7} ${x} ${y}`} stroke={green} strokeWidth="3" />)}
        </g>
      </g>
    );
  }
  const spots = [[-8, -14], [8, -18], [-6, -27], [6, -31], [0, -38]];
  return (
    <>
      {fruit && look.below && [-7, 0, 7].map((x) => <ellipse key={x} cx={x} cy="6" rx={3.4 * between(0.4, 0.85, part) + 1} ry={2.6 * between(0.4, 0.85, part) + 0.8} fill={fruitColor} stroke="#00000030" strokeWidth=".5" />)}
      <g transform={`scale(${k})`}>
        <path d="M0 0V-35M0 -8L-8 -15M0 -12L8 -19M0 -21L-6 -28" stroke={mix(look.leaf, '#7C5A3A', 0.5)} strokeWidth="2" fill="none" strokeLinecap="round" />
        {[[-8, -12, 25], [8, -16, -25], [-7, -23, 25], [7, -26, -25], [-3, -33, 50], [4, -8, -10]].map(([x, y, a]) => <Leaf key={`${x}${y}`} x={x} y={y} r={6.5} turn={a} fill={green} />)}
        {flowers && spots.map(([x, y]) => <circle key={y} cx={x} cy={y} r="2.8" fill={look.flower} />)}
        {fruit && !look.below && spots.map(([x, y]) => <ellipse key={y} cx={x} cy={y + 1} rx="2" ry="4.2" fill={fruitColor} transform={`rotate(${x * 3} ${x} ${y})`} />)}
      </g>
    </>
  );
}

/** One plant, standing on 0,0 and about 40 high when it is grown */
function Plant({ cropId, growth: { part, phase } }: { cropId: string; growth: Growth }) {
  if (phase === 'bare') return null;
  if (phase === 'over') return <path d="M-5 0v-5M0 0v-6M5 0v-4" stroke="#D6B36A" strokeWidth="2" strokeLinecap="round" />;
  if (phase === 'seed') {
    return (
      <>
        <ellipse cy="0" rx="6" ry="2.5" fill="#00000030" />
        <path d="M0 0v-4" stroke="#4ADE80" strokeWidth="1.8" strokeLinecap="round" />
      </>
    );
  }
  const turn = TURNS[cropId] ?? TURNS.wheat;
  const size = 0.35 + 0.65 * between(0.04, turn.fruit, part);
  const flowers = phase === 'flower';
  const fruit = phase === 'fruit' || phase === 'ripe';

  if (cropId === 'groundnut') {
    const green = mix('#22C55E', '#A3A93B', between(0.85, 1, part));
    return (
      <>
        {fruit && [-8, 0, 8].map((x) => (
          <g key={x}>
            <path d={`M${x * 0.5} 0L${x} 5`} stroke="#C9A26B" strokeWidth="1" />
            <ellipse cx={x} cy="7.5" rx={3 * between(turn.fruit - 0.15, turn.ripe, part) + 1} ry="2" fill="#E8C48A" stroke="#A9794A" strokeWidth=".6" />
          </g>
        ))}
        <g transform={`scale(${size})`}>
          {[[-11, -6, -25], [11, -6, 25], [-6, -13, -55], [6, -13, 55], [0, -8, 0], [0, -17, 90]].map(([x, y, a], i) => (
            <Leaf key={i} x={x} y={y} r={7.5} turn={a} fill={i % 2 ? green : '#16A34A'} />
          ))}
          {flowers && [[-8, -10], [7, -9], [1, -18]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.6" fill="#FACC15" />)}
        </g>
      </>
    );
  }

  if (cropId === 'cotton') {
    const open = phase === 'ripe';
    const green = mix('#15803D', '#8A8F3C', between(0.8, 1, part));
    return (
      <g transform={`scale(${size})`}>
        <path d="M0 0V-34M0 -10L-10 -20M0 -14L11 -24M0 -22L-8 -31" stroke="#7C5A3A" strokeWidth="2" fill="none" strokeLinecap="round" />
        {[[-11, -19, 20], [12, -23, -20], [-8, -31, 40], [6, -33, -30], [-5, -11, 10], [6, -12, -10]].map(([x, y, a], i) => (
          <Leaf key={i} x={x} y={y} r={6.5} turn={a} fill={i % 2 ? green : '#22A152'} />
        ))}
        {flowers && [[-10, -23], [10, -28], [0, -36]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="3" fill="#FEF3C7" stroke="#F9A8D4" strokeWidth="1" />)}
        {fruit && [[-11, -22], [11, -27], [0, -36], [5, -15]].map(([x, y]) =>
          open ? (
            <g key={x} fill="#fff" stroke="#E2E8F0" strokeWidth=".5">
              <circle cx={x - 2.4} cy={y} r="3.1" /><circle cx={x + 2.4} cy={y} r="3.1" /><circle cx={x} cy={y - 2.6} r="3.1" />
            </g>
          ) : (
            <ellipse key={x} cx={x} cy={y} rx="2.8" ry="3.6" fill="#65A30D" />
          )
        )}
      </g>
    );
  }

  if (cropId === 'tomato') {
    const color = mix('#84CC16', '#DC2626', between(turn.ripe - 0.08, turn.ripe + 0.08, part));
    return (
      <>
        {part > 0.22 && <path d="M3 0V-42" stroke="#B08968" strokeWidth="2" strokeLinecap="round" />}
        <g transform={`scale(${size})`}>
          <path d="M0 0C-3 -14 3 -24 0 -38" stroke="#15803D" strokeWidth="2" fill="none" strokeLinecap="round" />
          {[[-8, -10, 25], [8, -15, -25], [-9, -22, 20], [8, -28, -20], [-5, -35, 40], [4, -39, -40]].map(([x, y, a], i) => (
            <Leaf key={i} x={x} y={y} r={7} turn={a} fill={i % 2 ? '#22A152' : '#16A34A'} />
          ))}
          {flowers && [[-6, -16], [7, -22], [-3, -31]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.4" fill="#FDE047" />)}
          {fruit && [[-7, -14], [7, -20], [-6, -27], [5, -33]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="3.9" fill={color} />)}
        </g>
      </>
    );
  }

  const look = lookOf(cropId);
  if (look) return <PlantOf look={look} growth={{ day: 0, part, phase }} size={size} />;

  // wheat
  const green = mix('#22C55E', '#E0A526', between(0.74, 0.92, part));
  const dark = mix('#15803D', '#C88A15', between(0.74, 0.92, part));
  return (
    <g transform={`scale(${size})`} fill="none" strokeLinecap="round">
      {[[-9, -30], [-4, -36], [0, -39], [4, -35], [9, -29]].map(([x, y], i) => (
        <g key={x}>
          <path d={`M${x * 0.25} 0Q${x * 0.4} ${y * 0.6} ${x} ${y}`} stroke={i % 2 ? green : dark} strokeWidth="2.2" />
          {(flowers || fruit) && i !== 1 && i !== 3 && (
            <ellipse cx={x} cy={y - 3} rx="2.2" ry={flowers ? 4 : 5.5} fill={green} transform={`rotate(${x * 1.5} ${x} ${y})`} />
          )}
        </g>
      ))}
    </g>
  );
}

const DROPS = [[14, 0], [52, 34], [88, 12], [121, 50], [158, 22], [196, 44], [231, 6], [262, 38], [299, 18], [338, 48], [35, 66], [142, 74], [215, 80], [318, 78]];
const STARS = [[24, 18], [62, 40], [98, 14], [130, 34], [176, 16], [214, 44], [246, 22], [330, 60], [40, 62], [150, 58]];

/**
 * A moving picture of the farmer's field. Everything has a reason: the sky follows the clock and the forecast,
 * the ground has the colour of the farm's soil, and the crop is as old as it is since sowing.
 */
export function FarmScene({
  plots,
  sky,
  soil,
  water,
  cheer = null,
  onTap,
}: {
  plots: ScenePlot[];
  sky: Sky;
  soil: string;
  /** What the farm has on its map */
  water?: { well: boolean; pond: boolean };
  cheer?: Cheer;
  onTap?: (plot: ScenePlot, xPercent: number) => void;
}) {
  const id = useId().replace(/:/g, '');
  const box = useRef<SVGSVGElement>(null);
  const [seen, setSeen] = useState(true);
  // Standing still while it is off the screen saves battery
  useEffect(() => {
    if (!box.current || !('IntersectionObserver' in window)) return;
    const watch = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  const night = sky.sun.height < -4;
  const [top, low] = skyColors(sky);
  const { across } = sky.sun;
  const sun = { x: 24 + 312 * across, y: 78 - 56 * Math.sin(Math.PI * across) };
  const at = (u: number, y: number) => {
    const k = (y - FIELD_TOP) / (FIELD_END - FIELD_TOP);
    return 58 + 244 * u + (-66 + 132 * u) * k; // wider toward the front
  };
  const each = 1 / plots.length;

  return (
    <svg ref={box} viewBox={`0 0 ${W} ${H}`} className={`farm-scene block w-full select-none ${seen ? '' : 'still'} ${sky.windy ? 'windy' : ''}`}>
      <defs>
        <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} /><stop offset="1" stopColor={low} />
        </linearGradient>
        {plots.map((p) => <g key={p.id} id={`${id}p${p.id}`}><Plant cropId={p.cropId} growth={p.growth} /></g>)}
      </defs>

      <rect width={W} height={HORIZON + 8} fill={`url(#${id}sky)`} />
      {night ? (
        <>
          <g className="scene-twinkle" fill="#fff">{STARS.map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.2" />)}</g>
          <path d="M296 20a17 17 0 1 0 12 28a14 14 0 0 1 -12 -28Z" fill="#FEF9C3" />
        </>
      ) : !sky.rain && isUp(sky.sun) && (
        <g transform={`translate(${sun.x} ${sun.y})`}>
          <circle className="scene-glow" r="22" fill="#FDE68A" opacity=".45" /><circle r="13" fill="#FBBF24" />
        </g>
      )}
      <g className="scene-cloud" fill={sky.rain ? '#475569' : '#fff'} opacity={night ? 0.25 : 0.88}>
        <path d="M40 40a11 11 0 0 1 20 -7a14 14 0 0 1 25 5a9 9 0 0 1 -2 18h-40a8 8 0 0 1 -3 -16Z" />
        <path d="M206 30a9 9 0 0 1 16 -6a12 12 0 0 1 21 5a8 8 0 0 1 -2 15h-33a7 7 0 0 1 -2 -14Z" opacity=".85" />
        {sky.rain > 0 && <path d="M116 26a13 13 0 0 1 24 -8a16 16 0 0 1 29 6a10 10 0 0 1 -2 20h-48a9 9 0 0 1 -3 -18Z" />}
      </g>
      {!night && !sky.rain && (
        <g className="scene-birds" fill="none" stroke="#33415599" strokeWidth="1.6" strokeLinecap="round">
          <path d="M-30 34q4 -5 8 0q4 -5 8 0" /><path d="M-50 44q3 -4 6 0q3 -4 6 0" />
        </g>
      )}

      <path d={`M0 ${HORIZON}Q50 70 110 86T230 78T${W} 84V${H}H0Z`} fill={night ? '#1F5132' : '#6FBF73'} />
      <path d={`M0 ${HORIZON + 6}Q90 84 180 94T${W} 92V${H}H0Z`} fill={night ? '#256338' : '#86CF85'} />
      <g>
        <path d="M318 78h26v18h-26Z" fill="#F5E6C8" /><path d="M313 79l18 -13l18 13Z" fill="#B4532A" />
        <path d="M327 86h8v10h-8Z" fill={night ? '#FDE68A' : '#7C5A3A'} />
        <path d="M22 98v-13" stroke="#7C5A3A" strokeWidth="3" /><circle cx="22" cy="80" r="9" fill="#2E8B4B" /><circle cx="15" cy="85" r="6" fill="#37A05A" />
      </g>
      {water?.pond && <ellipse cx="284" cy="97" rx="19" ry="4.5" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="1" />}
      {water?.well && (
        <g>
          <ellipse cx="52" cy="98" rx="9" ry="3.5" fill="#64748B" /><path d="M43 98v6a9 3.5 0 0 0 18 0v-6a9 3.5 0 0 1 -18 0Z" fill="#94A3B8" />
          <ellipse cx="52" cy="98" rx="6" ry="2" fill="#0369A1" /><path d="M45 98v-12h14v12" stroke="#7C5A3A" strokeWidth="1.6" fill="none" />
        </g>
      )}

      {plots.map((p, i) => {
        const gap = plots.length > 1 ? 0.012 : 0;
        const [a, b] = [i * each + gap, (i + 1) * each - gap];
        const middle = (a + b) / 2;
        const many = Math.max(2, Math.round((p.cropId === 'wheat' ? 13 : 7) / plots.length)); // wheat stands close together
        const places = [...Array(many)].map((_, k) => a + ((b - a) * (k + 0.5)) / many);
        const tap = onTap && (() => onTap(p, (at(middle, 150) / W) * 100));
        return (
          <g
            key={p.id}
            {...(tap && {
              role: 'button',
              tabIndex: 0,
              'aria-label': p.name,
              onClick: tap,
              onKeyDown: (e: React.KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), tap()),
              className: 'cursor-pointer outline-none',
            })}
          >
            <path d={`M${at(a, FIELD_TOP)} ${FIELD_TOP}L${at(b, FIELD_TOP)} ${FIELD_TOP}L${at(b, FIELD_END)} ${FIELD_END}L${at(a, FIELD_END)} ${FIELD_END}Z`} fill={soil} />
            {ROWS.map(({ y, size }) => (
              <path key={y} d={`M${at(a, y + 2)} ${y + 2}L${at(b, y + 2)} ${y + 2}`} stroke="#00000026" strokeWidth={5 * size} />
            ))}
            {ROWS.map(({ y, size }, r) => (
              <g key={y} className="scene-row" style={{ animationDelay: `${-r * 0.7 - i * 0.4}s` }}>
                {places.map((u, k) => (
                  <use
                    key={k}
                    href={`#${id}p${p.id}`}
                    transform={`translate(${at(u, y)} ${y}) scale(${k % 2 ? size : size * 0.92} ${p.thirsty ? size * 0.72 : size}) ${p.thirsty ? `skewX(${k % 2 ? 22 : -22})` : ''}`}
                  />
                ))}
              </g>
            ))}
            {p.label && (
              <g transform={`translate(${at(middle, FIELD_END)} 205)`}>
                <rect x={-p.label.length * 3.6 - 7} y="-10" width={p.label.length * 7.2 + 14} height="17" rx="8.5" fill="#14532DDD" />
                <text textAnchor="middle" y="3" fontSize="11.5" fontWeight="700" fill="#fff">{p.label}</text>
              </g>
            )}
            {p.badge && (
              <g transform={`translate(${at(middle, 120)} 108)`}>
                <g className="scene-hop">
                  <circle r="13" fill="#fff" stroke={p.badge === 'water' ? '#0284C7' : '#EA580C'} strokeWidth="2.5" />
                  {p.badge === 'water' ? (
                    <path d="M0 -8C4 -3 6 0 6 3A6 6 0 0 1 -6 3C-6 0 -4 -3 0 -8Z" fill="#0EA5E9" />
                  ) : (
                    <path d="M0 -7V2M0 6v.5" stroke="#EA580C" strokeWidth="3.6" strokeLinecap="round" />
                  )}
                </g>
              </g>
            )}
          </g>
        );
      })}

      {sky.rain && (
        <g className="scene-rain" stroke="#DBEAFE" strokeWidth="1.6" strokeLinecap="round" opacity=".85" pointerEvents="none">
          {[-110, 0, 110].map((shift) => DROPS.map(([x, y]) => <path key={`${x}${shift}`} d={`M${x} ${y + 30 + shift}l-2 9`} />))}
        </g>
      )}
      {cheer && (
        <g pointerEvents="none">
          {DROPS.map(([x, y], i) => (
            <g key={x} className={cheer === 'water' ? 'scene-pour' : 'scene-rise'} style={{ animationDelay: `${(i % 7) * 0.16}s` }}>
              {cheer === 'water' ? (
                <path d={`M${x} ${90 + y * 0.6}c3 5 5 7 5 10a5 5 0 0 1 -10 0c0 -3 2 -5 5 -10Z`} fill="#38BDF8" />
              ) : (
                <path d={`M${x} ${150 + y * 0.5}l2.4 5.6l5.6 2.4l-5.6 2.4l-2.4 5.6l-2.4 -5.6l-5.6 -2.4l5.6 -2.4Z`} fill={i % 2 ? '#FACC15' : '#fff'} />
              )}
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}
