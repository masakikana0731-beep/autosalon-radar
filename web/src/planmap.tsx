// 会場図: 実際の地図・航空写真の上に、屋根を外した会場とブースを描き、元版のビーコンを立てる。
// 地図そのものは ../map3d.js（3D地図と同じ部品）。
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Map3D, type MapBooth } from "../map3d.js";
import { core } from "../app.js";

export interface PlanPin {
  key: string;
  x: number; // venue.json の座標(m)
  y: number;
  z: number; // 重なったときの上下
  node: ReactNode;
}
export interface PlanMapHandle {
  fit(x0: number, y0: number, x1: number, y1: number): void;
  center(lat: number, lng: number, zoom?: number): void;
  zoom(d: number): void;
  at(x: number, y: number): { x: number; y: number };
}

export function PlanMap({
  pins,
  booths,
  theme,
  ground,
  me,
  selected,
  onBooth,
  onHall,
  onMoved,
  onNear,
  start,
  handle,
}: {
  pins: PlanPin[];
  booths: MapBooth[];
  theme: string;
  ground: string;
  me: { lat: number; lng: number; accuracy: number } | null;
  selected: string | null;
  onBooth: (id: string, hall: string) => void;
  onHall: (id: string) => void;
  onMoved: () => void;
  onNear: (near: boolean) => void;
  start: [number, number, number, number]; // 最初に見せる範囲(m)
  handle: { current: PlanMapHandle | null };
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [map, setMap] = useState<Map3D | null>(null);
  const [message, setMessage] = useState("地図を準備しています");
  const on = useRef({ onBooth, onHall, onMoved, onNear });
  on.current = { onBooth, onHall, onMoved, onNear };
  const els = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    let live = true;
    els.current.clear();
    const m = new Map3D(
      box.current!,
      {
        pick: (id) => on.current.onHall(id),
        booth: (id, hall) => on.current.onBooth(id, hall),
        moved: () => on.current.onMoved(),
        near: (n) => on.current.onNear(n),
        note: (s) => live && core.toast(s),
      },
      { plan: true },
    );
    m.open(theme)
      .then(() => {
        if (!live) return;
        setMessage("");
        m.fit(...start, false);
        handle.current = m;
        setMap(m);
      })
      .catch(() => live && setMessage("このスマホでは地図を出せませんでした。「レーダー」を使ってください"));
    return () => {
      live = false;
      handle.current = null;
      m.close();
      setMap(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);

  const halls = core.venue().areas.filter((a) => a.kind === "hall");
  const here = core.where().hall;
  useEffect(() => map?.ground(ground), [map, ground]);
  useEffect(
    () => map?.update({ halls: halls.map((a) => ({ id: a.id, r: a, label: a.id === "EV" ? "イベントホール" : a.id, here: here === a.id })), booths }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map, booths, here, core.venue()],
  );
  useEffect(() => map?.selectBooth(selected), [map, selected]);
  useEffect(() => map?.me(me), [map, me]);

  for (const p of pins) if (!els.current.has(p.key)) els.current.set(p.key, document.createElement("div"));
  useEffect(() => {
    map?.place(pins.map((p) => ({ key: p.key, x: p.x, y: p.y, z: p.z, el: els.current.get(p.key)! })));
  });

  return (
    <div className="relative">
      <div
        ref={box}
        id="plan"
        aria-label="会場図。1本の指で動かし、2本の指で拡大できます"
        className="h-[min(62vh,560px)] w-full overflow-hidden rounded-[var(--radius)] bg-[var(--map-ground)]"
      />
      {message && (
        <p className="absolute inset-x-4 top-1/2 text-center text-sm font-bold text-[var(--dim)]">{message}</p>
      )}
      {map && pins.map((p) => createPortal(p.node, els.current.get(p.key)!, p.key))}
    </div>
  );
}
