import { useState } from 'react';
import { short } from './lib.js';

const nice = (m) => { if (m <= 0) return 1; const p = 10 ** Math.floor(Math.log10(m)), k = m / p; return (k <= 1 ? 1 : k <= 2 ? 2 : k <= 5 ? 5 : 10) * p; };
const bar = (x, y, w, h, up) => { const r = Math.min(4, w / 2, h); return up ? `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z` : `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w - r}Q${x + w},${y + h} ${x + w},${y + h - r}V${y}Z`; };

// rows: [{ label, tip, values: [..] }], series: [{ name, color }]
export function Bars({ rows, series, height = 200, width = 720, every = 1, label, fmt = short }) {
  const [tip, setTip] = useState(null), L = 52, B = 22, T = 8, all = rows.flatMap((r) => r.values);
  const max = nice(Math.max(0, ...all)), low = Math.min(0, ...all), min = low < 0 ? -nice(-low) : 0, y = (v) => T + ((max - v) / (max - min)) * (height - T - B), slot = (width - L) / rows.length;
  const w = Math.max(2, Math.min(24, (slot - 4) / series.length - 2)), show = (e, r) => { const b = e.currentTarget.getBoundingClientRect(); setTip({ x: Math.min(innerWidth - 90, Math.max(90, b.x + b.width / 2)), y: b.y, r }); };
  return <div>
    {series.length > 1 && <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>}
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={label}>
      {[min, (min + max) / 2, max].filter((v, i, a) => a.indexOf(v) === i).map((v) => <g key={v}><line x1={L} x2={width} y1={y(v)} y2={y(v)} stroke="currentColor" opacity={v === 0 ? 0.35 : 0.12} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{fmt(v)}</text></g>)}
      {rows.map((r, i) => <g key={r.label + i}>
        {series.map((s, k) => { const v = r.values[k], x = L + i * slot + slot / 2 - ((w + 2) * series.length - 2) / 2 + k * (w + 2), h = Math.abs(y(v) - y(0)); return h > 0.3 && <path key={k} className="bar" d={bar(x, v > 0 ? y(v) : y(0), w, h, v > 0)} fill={s.color} />; })}
        {i % every === 0 && <text x={L + i * slot + slot / 2} y={height - 5} textAnchor="middle">{r.label}</text>}
        <rect className="hit" x={L + i * slot} y={T} width={slot} height={height - T - B} tabIndex={0} role="img" aria-label={`${r.tip ?? r.label}: ${series.map((s, k) => `${s.name} ${fmt(r.values[k])}`).join(', ')}`} onPointerEnter={(e) => show(e, r)} onPointerLeave={() => setTip(null)} onFocus={(e) => show(e, r)} onBlur={() => setTip(null)} />
      </g>)}
    </svg>
    {tip && <div className="tip" style={{ left: tip.x, top: tip.y }}>{series.map((s, k) => <b key={s.name}>{fmt(tip.r.values[k])}{series.length > 1 && <small> {s.name}</small>}</b>)}{tip.r.tip ?? tip.r.label}</div>}
  </div>;
}
export const Meters = ({ rows, fmt }) => { const max = Math.max(1, ...rows.map((r) => r.value)); return <div>{rows.map((r) => <div className="meter" key={r.label}><span>{r.label}</span><div><i style={{ width: `${Math.max(0, (r.value / max) * 100)}%` }} /></div><span className="num">{fmt(r.value)}</span></div>)}</div>; };
