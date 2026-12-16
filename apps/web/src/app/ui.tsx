import { createPortal } from "react-dom";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ActivityEntry, AgentRecord } from "@glovebox/core";

/* ---------- icons (24px stroke) ---------- */
const P = {
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  key: "M15.5 7.5a3.5 3.5 0 1 1-3.4 4.4L4 20v-3h3v-3h3l2.1-2.1A3.5 3.5 0 0 1 15.5 7.5zM16 9.5h.01",
  bot: "M12 3v3M7 8h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3zM9 13h.01M15 13h.01M9.5 17h5",
  pulse: "M3 12h4l3-7 4 14 3-7h4",
  plug: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4",
  coin: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9.5c0-1.1 1.3-2 3-2s3 .9 3 2-1.3 1.6-3 2-3 .9-3 2 1.3 2 3 2 3-.9 3-2M12 6v1.5M12 16.5V18",
  shield: "M12 3l8 3v6c0 4.4-3.4 8.2-8 9-4.6-.8-8-4.6-8-9V6zM9 12l2 2 4-4",
  x: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  out: "M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l4-4-4-4M14 12H4",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  copy: "M9 9h10v10H9zM5 15V5h10",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  bell: "M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4",
  cog: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  flask: "M9 3h6M10 3v6L4.5 18.5A1.6 1.6 0 0 0 5.9 21h12.2a1.6 1.6 0 0 0 1.4-2.5L14 9V3M7.5 15h9",
  check: "M5 12.5l4.5 4.5L19 7.5",
  chev: "M9 6l6 6-6 6",
  arrow: "M7 17L17 7M8 7h9v9",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z",
  term: "M4 5h16v14H4zM8 10l2 2-2 2M12 14h4",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  inject: "M12 3v10M8 9l4 4 4-4M5 20h14",
  bolt: "M13 3L5 13h6l-1 8 8-10h-6z",
  eye: "M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  rows: "M4 6h16M4 12h16M4 18h16",
  cards: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  ext: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
};
export type IconName = keyof typeof P;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name]} />
    </svg>
  );
}
/** The pixel padlock from the landing page. */
export function PixelLock({ size = 18, color = "currentColor" }: { size?: number; color?: string }) {
  const rows = ["..111..", ".1...1.", ".1...1.", "1111111", "111.111", "111.111", "1111111"];
  return (
    <svg width={size} height={size} viewBox="0 0 7 7" fill={color} shapeRendering="crispEdges" aria-hidden="true">
      {rows.flatMap((r, y) => [...r].map((c, x) => (c === "1" ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" /> : null)))}
    </svg>
  );
}

/* ---------- formatting ---------- */
export const shortDid = (did: string) => {
  const h = did.replace(/^did:t3n:/, "");
  return `${h.slice(0, 6)}…${h.slice(-4)}`;
};
export const fmt = (n: number) => new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(n);
export function ago(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
const PALETTE = ["#ff5a1f", "#6d5ef0", "#1f8a5b", "#d4398a", "#0e8fb5", "#c98a04"];
const KNOWN: Record<string, string> = { "claude-code": "#d9673a", claude: "#d9673a", cursor: "#2f2d2a", codex: "#1f8a5b", windsurf: "#0e8fb5" };
export const colorFor = (s: string) => KNOWN[s] ?? PALETTE[[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTE.length]!;

export function agentState(a: AgentRecord): { label: string; tone: "ok" | "warn" | "bad" | "" } {
  if (a.revoked_ms) return { label: "Revoked", tone: "bad" };
  if (a.expires_secs && a.expires_secs * 1000 < Date.now()) return { label: "Expired", tone: "warn" };
  if (a.expires_secs && a.expires_secs * 1000 - Date.now() < 3 * 86400_000) return { label: "Expires soon", tone: "warn" };
  return { label: "Active", tone: "ok" };
}

/* ---------- activity parsing ---------- */
export interface Row {
  seq: number;
  at: number;
  hash: string;
  op: string;
  byAgent: boolean;
  actor: string;
  key?: string;
  host?: string;
  method?: string;
  result: "sent" | "refused" | "denied" | "error" | "ok";
  status?: string;
  reason?: string;
}
export function toRow(e: ActivityEntry): Row {
  const c = e.custom ?? {};
  const op = c.gb_op ?? e.function;
  let result: Row["result"] = "ok";
  if (e.outcome === "denied") result = "denied";
  else if (e.outcome === "error") result = "error";
  else if (c.gb_result === "sent") result = "sent";
  else if (c.gb_result === "refused") result = "refused";
  return {
    seq: e.seq_no, at: e.timestamp_ms, hash: e.hash, op, byAgent: e.caller_type === "agent", actor: e.actor,
    ...(c.gb_key ? { key: c.gb_key } : {}), ...(c.gb_host ? { host: c.gb_host } : {}), ...(c.gb_method ? { method: c.gb_method } : {}),
    ...(c.gb_status ? { status: c.gb_status } : {}), ...(c.gb_reason ? { reason: c.gb_reason } : {}), result,
  };
}
export const isBlocked = (r: Row) => r.result === "refused" || r.result === "denied" || r.result === "error";
export function ResultChip({ r }: { r: Row }) {
  if (r.result === "sent") {
    const s = Number(r.status);
    return <span className={`chip ${s >= 400 ? "warn" : "ok"}`}><i />HTTP {r.status}</span>;
  }
  if (r.result === "refused") return <span className="chip hot"><i />{r.reason}</span>;
  if (r.result === "denied") return <span className="chip bad"><i />denied by node</span>;
  if (r.result === "error") return <span className="chip bad"><i />error</span>;
  return <span className="chip"><i />{r.op}</span>;
}

/* ---------- skeletons ---------- */
export function Skel({ h = 16, w = "100%", r = 8, style }: { h?: number | string; w?: number | string; r?: number; style?: React.CSSProperties }) {
  return <span className="skel" style={{ height: h, width: w, borderRadius: r, ...style }} aria-hidden="true" />;
}
export function SkelRows({ n = 5, h = 44 }: { n?: number; h?: number }) {
  return <div className="skel-rows" aria-busy="true" aria-label="Loading">{Array.from({ length: n }, (_, i) => <div key={i} className="skel-row" style={{ height: h }}><Skel h={28} w={28} r={9} /><Skel h={12} w={`${40 + ((i * 17) % 35)}%`} /><Skel h={12} w={64} /></div>)}</div>;
}

/* ---------- charts ---------- */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e!.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Smooth two-series area chart with a hover crosshair. */
export function AreaChart({ days, height = 220 }: { days: Array<{ label: string; full: string; sent: number; blocked: number }>; height?: number }) {
  const [ref, W] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = height, padL = 30, padR = 10, padT = 14, padB = 26;
  const max = Math.max(4, ...days.map((d) => d.sent + d.blocked));
  const nice = Math.ceil(max / 4) * 4;
  const iw = Math.max(1, W - padL - padR), ih = H - padT - padB;
  const x = (i: number) => padL + (days.length === 1 ? iw / 2 : (i / (days.length - 1)) * iw);
  const y = (v: number) => padT + ih - (v / nice) * ih;
  const smooth = (pts: Array<[number, number]>) => pts.reduce((d, p, i, a) => {
    if (i === 0) return `M${p[0]},${p[1]}`;
    const q = a[i - 1]!; const cx = (q[0] + p[0]) / 2;
    return `${d} C${cx},${q[1]} ${cx},${p[1]} ${p[0]},${p[1]}`;
  }, "");
  const sentPts = days.map((d, i) => [x(i), y(d.sent + d.blocked)] as [number, number]);
  const blkPts = days.map((d, i) => [x(i), y(d.blocked)] as [number, number]);
  const area = (pts: Array<[number, number]>) => `${smooth(pts)} L${x(days.length - 1)},${y(0)} L${x(0)},${y(0)} Z`;
  const onMove = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    setHover(Math.max(0, Math.min(days.length - 1, Math.round(((px - padL) / iw) * (days.length - 1)))));
  };
  const h = hover !== null ? days[hover] : null;
  return (
    <div ref={ref} className="area" style={{ height: H }}>
      {W > 0 && (
        <svg width={W} height={H} onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label="Calls per day, sent and blocked">
          <defs>
            <linearGradient id="gSent" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff5a1f" stopOpacity=".22" /><stop offset="1" stopColor="#ff5a1f" stopOpacity="0" /></linearGradient>
            <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#1d1b19" strokeOpacity=".22" strokeWidth="2" /></pattern>
          </defs>
          {[0, nice / 2, nice].map((t) => <g key={t}><line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="gridline" /><text x={0} y={y(t) + 4} className="axis">{t}</text></g>)}
          <path d={area(sentPts)} fill="url(#gSent)" className="draw-fade" />
          <path d={smooth(sentPts)} fill="none" stroke="#ff5a1f" strokeWidth={2.2} className="draw" pathLength={1} />
          <path d={area(blkPts)} fill="url(#hatch)" className="draw-fade" />
          <path d={smooth(blkPts)} fill="none" stroke="#1d1b19" strokeWidth={1.6} strokeDasharray="4 4" />
          {days.map((d, i) => { const st = Math.ceil(days.length / Math.max(2, Math.min(7, Math.floor(W / 80)))); return (i === days.length - 1 || (i % st === 0 && days.length - 1 - i >= st * 0.75)) && ( <text key={i} x={x(i)} y={H - 6} textAnchor={i === days.length - 1 ? "end" : i === 0 ? "start" : "middle"} className="axis">{d.label}</text>); })}
          {h && hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={padT} y2={y(0)} stroke="#1d1b19" strokeOpacity=".25" />
              <circle cx={x(hover)} cy={y(h.sent + h.blocked)} r={5} fill="#fff" stroke="#ff5a1f" strokeWidth={2.5} />
              {h.blocked > 0 && <circle cx={x(hover)} cy={y(h.blocked)} r={4} fill="#1d1b19" />}
            </g>
          )}
        </svg>
      )}
      {h && hover !== null && (
        <div className="tip-card" style={{ left: Math.min(Math.max(x(hover) - 70, 0), W - 150), top: 4 }}>
          <b>{h.full}</b>
          <span><i style={{ background: "#ff5a1f" }} />{h.sent} sent</span>
          <span><i style={{ background: "#1d1b19" }} />{h.blocked} blocked</span>
        </div>
      )}
    </div>
  );
}

/** One square per call, coloured by outcome. Hover a group to highlight it. */
export function Waffle({ parts, cap = 120 }: { parts: Array<{ label: string; value: number; color: string }>; cap?: number }) {
  const [on, setOn] = useState<number | null>(null);
  const total = parts.reduce((a, p) => a + p.value, 0);
  const scale = total > cap ? cap / total : 1;
  const cells: number[] = [];
  parts.forEach((p, i) => { const n = Math.round(p.value * scale) || (p.value > 0 ? 1 : 0); for (let k = 0; k < n; k++) cells.push(i); });
  return (
    <div className="waffle-wrap">
      <div className="waffle" aria-hidden="true">
        {cells.length === 0 ? Array.from({ length: 40 }, (_, i) => <span key={i} className="empty" />) :
          cells.map((g, i) => <span key={i} style={{ background: parts[g]!.color, animationDelay: `${i * 6}ms` }} className={on !== null && on !== g ? "dim" : ""} />)}
      </div>
      <div className="legend-list">
        {parts.map((p, i) => (
          <button key={p.label} className={`legend-row ${on === i ? "on" : ""}`} onPointerEnter={() => setOn(i)} onPointerLeave={() => setOn(null)} onFocus={() => setOn(i)} onBlur={() => setOn(null)}>
            <i style={{ background: p.color }} /><span>{p.label}</span><b>{fmt(p.value)}</b><em>{total ? Math.round((p.value / total) * 100) : 0}%</em>
          </button>
        ))}
        {scale < 1 && <span className="tiny">1 square ≈ {fmt(1 / scale)} calls</span>}
      </div>
    </div>
  );
}

export function Ring({ value, max, size = 46, stroke = 5, color = "#ff5a1f", label }: { value: number; max: number; size?: number; stroke?: number; color?: string; label?: ReactNode }) {
  const r = (size - stroke) / 2, C = 2 * Math.PI * r;
  const pct = Math.min(1, value / Math.max(1, max));
  return (
    <span className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}><circle cx={size / 2} cy={size / 2} r={r} stroke="var(--line)" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={pct >= 1 ? "var(--bad)" : pct > 0.8 ? "var(--warn)" : color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${C * pct} ${C}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} className="ring-arc" /></svg>
      {label !== undefined && <em>{label}</em>}
    </span>
  );
}

export function Spark({ values, color = "#ff5a1f", w = 96, h = 28 }: { values: number[]; color?: string; w?: number; h?: number }) {
  const max = Math.max(1, ...values);
  const bw = w / values.length;
  return (
    <svg width={w} height={h} className="spark" aria-hidden="true">
      {values.map((v, i) => <rect key={i} x={i * bw + 1} y={h - Math.max(2, (v / max) * h)} width={Math.max(1, bw - 2)} height={Math.max(2, (v / max) * h)} rx={1.5} fill={v ? color : "var(--line)"} />)}
    </svg>
  );
}

export function Usage({ used, limit }: { used: number; limit: number }) {
  const pct = Math.min(100, (used / Math.max(1, limit)) * 100);
  return (
    <div className="usage" data-tip={`${used} of ${limit} calls used today`}>
      <div className={`bar ${pct >= 100 ? "full" : pct >= 80 ? "warn" : ""}`}><i style={{ width: `${Math.max(pct, used > 0 ? 3 : 0)}%` }} /></div>
      <span>{used}/{limit}</span>
    </div>
  );
}

/* ---------- overlays ---------- */
export function Drawer({ title, sub, onClose, children, foot }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode }) {
  useEsc(onClose);
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={title}>
        <div className="drawer-head"><div><h2>{title}</h2>{sub && <div className="drawer-sub">{sub}</div>}</div><button className="x" onClick={onClose} aria-label="Close" data-tip="Close (Esc)"><Icon name="x" size={16} /></button></div>
        <div className="drawer-body">{children}</div>
        {foot && <div className="drawer-foot">{foot}</div>}
      </aside>
    </div>,
    document.body,
  );
}
export function Modal({ title, onClose, children, wide }: { title: string; onClose?: () => void; children: ReactNode; wide?: boolean }) {
  useEsc(onClose ?? (() => {}));
  return createPortal(
    <div className="scrim center" onMouseDown={(e) => onClose && e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2>{onClose && <button className="x" onClick={onClose} aria-label="Close" data-tip="Close (Esc)"><Icon name="x" size={16} /></button>}</div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
export function useEsc(fn: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && fn();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [fn]);
}

export function CopyButton({ text, label = "Copy", tip }: { text: string; label?: string; tip?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="btn btn-ghost btn-sm" type="button" data-tip={tip ?? "Copy to clipboard"} onClick={async () => { try { await navigator.clipboard.writeText(text); } catch { /* blocked */ } setDone(true); setTimeout(() => setDone(false), 1500); }}>
      <Icon name={done ? "check" : "copy"} size={14} />{done ? "Copied" : label}
    </button>
  );
}

/* ---------- popover ---------- */
export function usePop() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", h); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); window.removeEventListener("keydown", k); };
  }, [open]);
  return { open, setOpen, ref };
}

/* ---------- toasts ---------- */
type Toast = { id: number; text: string; err?: boolean };
const ToastCtx = createContext<(text: string, err?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, err = false) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, err }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), err ? 7000 : 3500);
  }, []);
  const v = useMemo(() => push, [push]);
  return (
    <ToastCtx.Provider value={v}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{items.map((t) => <div key={t.id} className={`toast ${t.err ? "err" : ""}`}><span className="toast-dot" />{t.text}</div>)}</div>
    </ToastCtx.Provider>
  );
}
