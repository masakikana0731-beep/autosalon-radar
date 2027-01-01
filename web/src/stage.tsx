// 元版の画面と、地図・レーダー・StopWatchの部品（../app.js）をつなぐところ
import { memo, useEffect, useRef, useSyncExternalStore } from "react";
import { core } from "../app.js";

export function useCore() {
  useSyncExternalStore(core.subscribe, core.version);
  return core;
}

// index.html の部品を、この場所へ移して出す。画面を離れるときは元の置き場へ戻す
export function Slot({ id }: { id: "home" | "watch" }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const part = document.getElementById(`t-${id}`)!;
    ref.current!.append(part);
    core.go(id);
    return () => {
      document.getElementById("park")!.append(part);
      core.go("");
    };
  }, [id]);
  return <div ref={ref} />;
}

// ---- 会場図（元版のマップ）の座標 ------------------------------------
// 元版は公式フロアマップの画像に合わせた座標だった。ここでは data/venue.json（m）を
// そのまま縮めて使い、3D地図・StopWatchと同じ向き・同じ位置にそろえる。
export const M_PER_UNIT = 0.56;
const LEFT = -78;
const TOP = -421.5;
export const toMap = (x: number, y: number) => ({
  x: (x - LEFT) / M_PER_UNIT,
  y: (y - TOP) / M_PER_UNIT,
});
export const toVenue = (x: number, y: number) => ({
  x: x * M_PER_UNIT + LEFT,
  y: y * M_PER_UNIT + TOP,
});
export function hallRect(id: string) {
  const a = core.venue().areas.find((r) => r.id === id);
  if (!a) return undefined;
  const p = toMap(a.x0, a.y0);
  return { ...p, w: (a.x1 - a.x0) / M_PER_UNIT, h: (a.y1 - a.y0) / M_PER_UNIT };
}

// 会場図の下地。OpenStreetMapの建物・道路と、ホールの枠を線で描く（公式の画像は使わない）
const AREAS = new Set(["building", "park", "water", "parking"]);
const ORDER = ["water", "park", "parking", "path", "road", "road_major", "rail", "building"];
export const VenueBase = memo(function VenueBase({
  radar,
  here,
  ready,
}: {
  radar: boolean;
  here: string;
  ready: boolean;
}) {
  const layers = ready ? (core.basemap()?.layers ?? {}) : {};
  const halls = core.venue().areas.filter((a) => a.kind === "hall");
  const d = (p: number[]) => {
    let s = "";
    for (let i = 0; i < p.length; i += 2) {
      const q = toMap(p[i]!, p[i + 1]!);
      s += `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
    }
    return s;
  };
  const near = (p: number[]) => {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < p.length; i += 2) {
      const q = toMap(p[i]!, p[i + 1]!);
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
    }
    return x1 > 0 && x0 < 1200 && y1 > 0 && y0 < 1000;
  };
  const c = radar
    ? { road: "#1d4a30", area: "#12301f", hall: "#123522", line: "#4ade80", text: "#bbf7d0", sub: "#86efac", here: "#1f6b40" }
    : { road: "var(--surface)", area: "var(--map-bld)", hall: "var(--bay)", line: "var(--out)", text: "var(--bayInk)", sub: "var(--out)", here: "var(--here)" };
  const tint: Record<string, string> = radar
    ? {}
    : { water: "var(--map-water)", park: "var(--map-green)", parking: "var(--map-parking)", rail: "var(--out)" };
  const width: Record<string, number> = { path: 2.5, road: 9, road_major: 15, rail: 3 };
  return (
    <svg viewBox="0 0 1200 1000" aria-hidden="true" className="absolute inset-0 h-full w-full">
      {ORDER.flatMap((k) =>
        (layers[k] ?? []).filter(near).map((p, i) => (
          <path
            key={`${k}${i}`}
            d={d(p)}
            fill={AREAS.has(k) ? (tint[k] ?? c.area) : "none"}
            stroke={AREAS.has(k) ? "none" : (tint[k] ?? c.road)}
            strokeWidth={width[k]}
            strokeDasharray={k === "rail" ? "10 6" : undefined}
          />
        )),
      )}
      {halls.map((a) => {
        const r = hallRect(a.id)!;
        const ev = a.id === "EV";
        return (
          <g key={a.id}>
            <rect
              x={r.x + 1.5}
              y={r.y + 1.5}
              width={r.w - 3}
              height={r.h - 3}
              rx={5}
              fill={here === a.id ? c.here : c.hall}
              stroke={c.line}
              strokeWidth={2}
            />
            <text
              x={r.x + r.w / 2}
              y={r.y + r.h / 2 + (ev ? 9 : 20)}
              textAnchor="middle"
              fontSize={ev ? 25 : 58}
              fontWeight={800}
              fill={here === a.id && !radar ? "var(--hereInk)" : c.text}
              opacity={here === a.id ? 0.9 : 0.34}
            >
              {ev ? "イベントホール" : a.id}
            </text>
          </g>
        );
      })}
      {[["西ホール", "W"], ["中ホール", "C"], ["東ホール", "E"], ["北ホール", "N"]].map(([t, id]) => {
        const r = hallRect(id!);
        return (
          r && (
            <text key={id} x={r.x + r.w / 2} y={id === "N" ? r.y - 9 : r.y + r.h + 30} textAnchor="middle" fontSize={24} fontWeight={800} fill={c.sub}>
              {t}
            </text>
          )
        );
      })}
      {/* 実際の北の向き */}
      <g transform={`translate(1130 900) rotate(${-core.venue().northDeg})`}>
        <circle r={34} fill={radar ? "#0b1f14" : "var(--surface)"} opacity={0.9} />
        <path d="M0 -26 9 8 0 2 -9 8Z" fill={radar ? c.line : "#cf3434"} />
      </g>
      <text x={1130} y={955} textAnchor="middle" fontSize={20} fontWeight={800} fill={c.sub}>
        北
      </text>
    </svg>
  );
});
