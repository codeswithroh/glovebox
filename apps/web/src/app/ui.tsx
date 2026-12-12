import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { ActivityEntry, AgentRecord } from "@glovebox/core";

/* ---------- icons ---------- */
const P = {
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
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
};
export function Icon({ name, size = 18 }: { name: keyof typeof P; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name]} />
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
const PALETTE = ["#0f766e", "#4f46e5", "#d97706", "#db2777", "#0891b2", "#65a30d"];
export const colorFor = (s: string) => PALETTE[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length]!;

export function agentState(a: AgentRecord): { label: string; tone: "teal" | "amber" | "red" | "" } {
  if (a.revoked_ms) return { label: "Revoked", tone: "red" };
  if (a.expires_secs && a.expires_secs * 1000 < Date.now()) return { label: "Expired", tone: "amber" };
  if (a.expires_secs && a.expires_secs * 1000 - Date.now() < 3 * 86400_000) return { label: "Expires soon", tone: "amber" };
  return { label: "Active", tone: "teal" };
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
export function ResultChip({ r }: { r: Row }) {
  if (r.result === "sent") {
    const s = Number(r.status);
    return <span className={`chip ${s >= 400 ? "amber" : "teal"}`}>HTTP {r.status}</span>;
  }
  if (r.result === "refused") return <span className="chip amber">{r.reason}</span>;
  if (r.result === "denied") return <span className="chip red">denied by node</span>;
  if (r.result === "error") return <span className="chip red">error</span>;
  return <span className="chip">{r.op}</span>;
}

/* ---------- charts ---------- */
export function Donut({ parts, size = 150, center }: { parts: Array<{ value: number; color: string }>; size?: number; center: ReactNode }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const r = size / 2 - 12;
  const C = 2 * Math.PI * r;
  let off = 0;
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Outcome breakdown">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line-2)" strokeWidth={16} />
        {total > 0 &&
          parts.filter((p) => p.value > 0).map((p, i) => {
            const len = (p.value / total) * C;
            const el = (
              <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth={16}
                strokeDasharray={`${Math.max(len - 2, 0.5)} ${C}`} strokeDashoffset={-off} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
            );
            off += len;
            return el;
          })}
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", textAlign: "center" }}>{center}</div>
    </div>
  );
}

export function Bars({ days }: { days: Array<{ label: string; sent: number; refused: number }> }) {
  const W = 640, H = 200, pad = 24, bottom = 22;
  const max = Math.max(4, ...days.map((d) => d.sent + d.refused));
  const bw = (W - pad * 2) / days.length;
  const y = (v: number) => (H - bottom) - (v / max) * (H - bottom - 12);
  const ticks = [0, Math.ceil(max / 2), max];
  return (
    <svg className="bars" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Calls per day">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad} x2={W - pad / 2} y1={y(t)} y2={y(t)} stroke="var(--line-2)" />
          <text x={0} y={y(t) + 4}>{t}</text>
        </g>
      ))}
      {days.map((d, i) => {
        const x = pad + i * bw + bw * 0.2;
        const w = bw * 0.6;
        const hs = (H - bottom) - y(d.sent);
        const hr = (H - bottom) - y(d.refused);
        return (
          <g key={i}>
            <title>{`${d.label}: ${d.sent} sent, ${d.refused} refused`}</title>
            {d.sent > 0 && <rect x={x} y={y(d.sent)} width={w} height={hs} rx={4} fill="var(--teal)" />}
            {d.refused > 0 && <rect x={x} y={y(d.sent) - hr - (d.sent > 0 ? 2 : 0)} width={w} height={hr} rx={4} fill="var(--amber)" />}
            {(i % 2 === 0 || days.length <= 7) && <text x={x + w / 2} y={H - 4} textAnchor="middle">{d.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function Usage({ used, limit }: { used: number; limit: number }) {
  const pct = Math.min(100, (used / Math.max(1, limit)) * 100);
  return (
    <div className="usage">
      <div className={`bar ${pct >= 100 ? "full" : pct >= 80 ? "warn" : ""}`}><i style={{ width: `${Math.max(pct, used > 0 ? 3 : 0)}%` }} /></div>
      <span>{used}/{limit}</span>
    </div>
  );
}

/* ---------- overlays ---------- */
export function Drawer({ title, onClose, children, foot }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode }) {
  useEsc(onClose);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={title}>
        <div className="drawer-head"><h2>{title}</h2><button className="x" onClick={onClose} aria-label="Close"><Icon name="x" size={16} /></button></div>
        <div className="drawer-body">{children}</div>
        {foot && <div className="drawer-foot">{foot}</div>}
      </aside>
    </div>
  );
}
export function Modal({ title, onClose, children }: { title: string; onClose?: () => void; children: ReactNode }) {
  useEsc(onClose ?? (() => {}));
  return (
    <div className="scrim center" onMouseDown={(e) => onClose && e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2>{onClose && <button className="x" onClick={onClose} aria-label="Close"><Icon name="x" size={16} /></button>}</div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
function useEsc(fn: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && fn();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [fn]);
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="btn btn-ghost btn-sm" type="button" onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      <Icon name="copy" size={14} />{done ? "Copied" : label}
    </button>
  );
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
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{items.map((t) => <div key={t.id} className={`toast ${t.err ? "err" : ""}`}>{t.text}</div>)}</div>
    </ToastCtx.Provider>
  );
}
