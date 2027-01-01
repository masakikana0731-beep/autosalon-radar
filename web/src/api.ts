// 元版はサーバー（actions）へ聞きに行っていた。ここでは同じ名前の関数を、スマホの中の保存（../app.js）につなぐ。
import { core } from "../app.js";

export interface Item {
  id: number;
  personName: string | null;
  boothName: string;
  hall: string | null;
  boothNumber: string | null;
  eventDate: string | null;
  startTime: string | null;
  endTime: string | null;
  eventTitle: string | null;
  note: string | null;
  sourceUrl: string | null;
  status: "confirmed" | "unconfirmed";
  isFavorite: boolean;
  favoriteLevel: number;
  visitedAt: string | null;
}
type Input = Omit<Item, "id" | "isFavorite" | "visitedAt">;

// 元版のサーバーと同じ並び: 日にち、開始時刻、ブース名、名前（未発表は後ろ）
const byNullable = (x: string | null, y: string | null) =>
  x === y ? 0 : x == null ? 1 : y == null ? -1 : x < y ? -1 : 1;
const ja = new Intl.Collator("ja");

export const api = {
  async listAppearances(_: object): Promise<{ items: Item[] }> {
    await core.ready;
    const items = core.items().map((a) => ({
      id: a.id,
      personName: a.personName ?? null,
      boothName: a.boothName,
      hall: a.hall ?? null,
      boothNumber: a.boothNumber == null ? null : String(a.boothNumber),
      eventDate: a.eventDate ?? null,
      startTime: a.startTime ?? null,
      endTime: a.endTime ?? null,
      eventTitle: a.eventTitle ?? null,
      note: a.note ?? null,
      sourceUrl: /^https?:\/\//.test(a.sourceUrl ?? "") ? a.sourceUrl : null,
      status: a.status === "confirmed" ? ("confirmed" as const) : ("unconfirmed" as const),
      isFavorite: a.favoriteLevel >= 1,
      favoriteLevel: a.favoriteLevel,
      visitedAt: a.seen ? "seen" : null,
    }));
    items.sort(
      (a, b) =>
        byNullable(a.eventDate, b.eventDate) ||
        byNullable(a.startTime, b.startTime) ||
        ja.compare(a.boothName, b.boothName) ||
        ja.compare(a.personName ?? "", b.personName ?? "") ||
        a.id - b.id,
    );
    return { items };
  },
  async setFavoriteLevel(a: { id: number; favoriteLevel: number }) {
    core.fav(a.id, a.favoriteLevel);
  },
  async setVisited(a: { id: number; visited: boolean }) {
    core.seen(a.id, a.visited);
  },
  async createAppearance(p: Input) {
    return { id: core.add({ ...p }) };
  },
  async updateAppearance({ id, ...p }: Input & { id: number }) {
    core.edit(id, { ...p });
  },
  async deleteAppearance(a: { id: number }) {
    core.remove(a.id);
  },
};
