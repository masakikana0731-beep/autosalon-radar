// まとめずに読む部品（../app.js など）の型
type Rect = { id: string; kind?: string; name?: string; hall?: string; tentative?: boolean; x0: number; y0: number; x1: number; y1: number };
type RawItem = { id: number; personName: string | null; boothName: string; hall: string | null; boothNumber: string | null; eventDate: string | null; startTime: string | null; endTime: string | null; eventTitle: string | null; note: string | null; sourceUrl: string | null; status: string; favoriteLevel: number; seen: boolean };
declare module "*/app.js" {
  export const core: {
    ready: Promise<void>; subscribe(f: () => void): () => void; version(): number;
    onGo: (view: string) => void; onPin: (key: string) => void;
    items(): RawItem[]; venue(): { areas: Rect[]; booths: Rect[]; northDeg: number; geo?: { lat0: number; lng0: number } }; basemap(): { layers: Record<string, number[][]> } | null;
    pill(): { s: string; text: string }; trial(): boolean; endTrial(): void; view(): string; placing(): boolean; stale(): boolean;
    sel(): Rect | null; pick(id: string, move?: boolean): void; inHall(id: string): RawItem[]; go(tab: string): void; show(view: string): void; redraw(): void;
    where(): { name: string; id: string; hall: string }; askWhere(): void; setHere(id: string): void; away(it: unknown): string;
    fav(id: number, level: number): void; seen(id: number, on: boolean): void; edit(id: number, patch: Record<string, unknown>): void; add(p: Record<string, unknown>): number; remove(id: number): void;
    setPins(l: unknown[]): void; showOnMap(it: unknown): void; place(it: unknown): void;
  };
}
declare module "*/radar.js" { export function symbol(shape: string, fav: number, inner?: boolean): string; }
declare module "*/venue3d.js" { export function toAF(p: [number, number]): [number, number]; export function toLngLat(a: number, f: number): [number, number]; }
