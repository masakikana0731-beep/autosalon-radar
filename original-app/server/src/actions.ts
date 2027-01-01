// Actions for the Tokyo Auto Salon 2027 companion manager.
//
// One row per appearance: who (personName, null while the performer is
// unannounced), where (boothName / hall / boothNumber), when (eventDate
// "YYYY-MM-DD", startTime/endTime "HH:MM", all null while unannounced —
// never guess a time), plus sourceUrl and confirmed/unconfirmed status.
//
// `importAppearances` is the ingestion path for information collected
// later (e.g. by the user's agent): it upserts by
// person+booth+date+startTime and merges non-null fields, so a partial
// update (booth number announced later) does not wipe known fields or
// the user's favorite flag.

import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, eq } from "drizzle-orm";
import * as schema from "./schema";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v == null || v === "" ? null : v));

const appearanceInput = z.object({
  personName: optionalText(100),
  boothName: z.string().trim().min(1, "ブース名を入れてください").max(120),
  hall: optionalText(60),
  boothNumber: optionalText(30),
  eventDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "出演日は YYYY-MM-DD 形式で入れてください")
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "開始時刻は HH:MM 形式で入れてください")
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  endTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "終了時刻は HH:MM 形式で入れてください")
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  eventTitle: optionalText(120),
  note: optionalText(500),
  sourceUrl: z
    .string()
    .trim()
    .max(2000)
    .refine((v) => v === "" || /^https?:\/\//.test(v), "出典URLは http(s):// から始まるURLを入れてください")
    .nullable()
    .optional()
    .transform((v) => (v == null || v === "" ? null : v)),
  status: z.enum(["confirmed", "unconfirmed"]).default("unconfirmed"),
  // Favorite level: 0=なし, 1=気になる, 2=好き, 3=本命. Optional so older
  // callers that only send isFavorite still work (true maps to level 2).
  favoriteLevel: z.number().int().min(0).max(3).optional(),
  isFavorite: z.boolean().optional(),
});

type AppearanceInput = z.infer<typeof appearanceInput>;

// Resolve the stored pair from either input shape: an explicit level wins,
// otherwise a legacy isFavorite=true means level 2 (好き).
function favoriteFields(input: { favoriteLevel?: number; isFavorite?: boolean }): {
  favoriteLevel: number;
  isFavorite: boolean;
} {
  const favoriteLevel = input.favoriteLevel ?? (input.isFavorite ? 2 : 0);
  return { favoriteLevel, isFavorite: favoriteLevel >= 1 };
}

function withFavorite(input: AppearanceInput) {
  const { favoriteLevel: _level, isFavorite: _fav, ...rest } = input;
  return { ...rest, ...favoriteFields(input) };
}
type AppearanceRow = typeof schema.appearances.$inferSelect;

const appearanceOut = z.object({
  id: z.number(),
  personName: z.string().nullable(),
  boothName: z.string(),
  hall: z.string().nullable(),
  boothNumber: z.string().nullable(),
  eventDate: z.string().nullable(),
  startTime: z.string().nullable(),
  endTime: z.string().nullable(),
  eventTitle: z.string().nullable(),
  note: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  status: z.enum(["confirmed", "unconfirmed"]),
  isFavorite: z.boolean(),
  favoriteLevel: z.number(),
  // ISO instant the user checked this appearance off as seen, or null.
  visitedAt: z.string().nullable(),
  updatedAt: z.string(),
});

function toOut(row: AppearanceRow): z.infer<typeof appearanceOut> {
  return {
    id: row.id,
    personName: row.personName,
    boothName: row.boothName,
    hall: row.hall,
    boothNumber: row.boothNumber,
    eventDate: row.eventDate,
    startTime: row.startTime,
    endTime: row.endTime,
    eventTitle: row.eventTitle,
    note: row.note,
    sourceUrl: row.sourceUrl,
    status: row.status,
    isFavorite: row.favoriteLevel >= 1,
    favoriteLevel: row.favoriteLevel,
    visitedAt: row.visitedAt ? row.visitedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Timeline order: by date (undated last), then start time (unannounced
// last), then booth and person so same-slot rows stay stable.
function compareRows(a: AppearanceRow, b: AppearanceRow): number {
  const byNullable = (x: string | null, y: string | null) =>
    x == null && y == null ? 0 : x == null ? 1 : y == null ? -1 : x < y ? -1 : x > y ? 1 : 0;
  return (
    byNullable(a.eventDate, b.eventDate) ||
    byNullable(a.startTime, b.startTime) ||
    a.boothName.localeCompare(b.boothName, "ja") ||
    (a.personName ?? "").localeCompare(b.personName ?? "", "ja") ||
    a.id - b.id
  );
}

function naturalKey(input: {
  personName: string | null;
  boothName: string;
  eventDate: string | null;
  startTime: string | null;
}): string {
  return [input.personName ?? "", input.boothName, input.eventDate ?? "", input.startTime ?? ""]
    .map((s) => s.trim().toLowerCase())
    .join("|");
}

const okResponse = z.object({ ok: z.literal(true) });

// Confirmed-at-build-time starter rows handed over with the request.
// Dates/times were not announced for any of them, so they stay null.
const SEED: AppearanceInput[] = [
  {
    personName: "橘香恋",
    boothName: "FIEVILLE",
    hall: null,
    boothNumber: null,
    eventDate: null,
    startTime: null,
    endTime: null,
    eventTitle: null,
    note: "ブース番号未確認",
    sourceUrl: null,
    status: "confirmed",
    favoriteLevel: 0,
  },
  ...["百合川サシャ", "鐘海結衣", "上野彩", "佐藤しの"].map(
    (personName): AppearanceInput => ({
      personName,
      boothName: "ZENEW",
      hall: "北ホール9",
      boothNumber: "904",
      eventDate: null,
      startTime: null,
      endTime: null,
      eventTitle: null,
      note: null,
      sourceUrl: null,
      status: "confirmed",
      favoriteLevel: 0,
    }),
  ),
  {
    personName: null,
    boothName: "Air Force Suspension",
    hall: "ホール11",
    boothNumber: "1107",
    eventDate: null,
    startTime: null,
    endTime: null,
    eventTitle: null,
    note: "出演者未発表",
    sourceUrl: null,
    status: "confirmed",
    favoriteLevel: 0,
  },
];

export const Actions = {
  listAppearances: defineAction({
    description:
      "東京オートサロン2027のコンパニオン出演登録を全件、日付・登場時間順（未定・未発表は後ろ）で返す。",
    request: z.object({}),
    response: z.object({ items: z.array(appearanceOut) }),
    async handler(ctx) {
      const rows = await ctx
        .db<typeof schema>()
        .select()
        .from(schema.appearances)
        .orderBy(asc(schema.appearances.id));
      return { items: rows.sort(compareRows).map(toOut) };
    },
  }),

  createAppearance: defineAction({
    description:
      "コンパニオンの出演を1件追加する。personNameは出演者未発表ならnull、eventDateはYYYY-MM-DD、startTime/endTimeはHH:MMで、未発表の項目は推測せずnullにする。メインステージの出演はboothNameを「メインステージ」、hallを「イベントホール」にすると会場マップのイベントホール位置にピンが立つ。",
    request: appearanceInput,
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.appearances)
        .values({ ...withFavorite(args), updatedAt: new Date() })
        .returning({ id: schema.appearances.id });
      if (!inserted) throw new Error("追加できませんでした");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateAppearance: defineAction({
    description: "既存の出演登録1件をid指定で全項目上書き更新する（未発表に戻す項目はnull）。",
    request: appearanceInput.extend({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { id, ...rest } = args;
      const fields = withFavorite(rest);
      await ctx
        .db<typeof schema>()
        .update(schema.appearances)
        .set({ ...fields, updatedAt: new Date() })
        .where(eq(schema.appearances.id, id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteAppearance: defineAction({
    description: "出演登録1件をid指定で削除する。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await ctx
        .db<typeof schema>()
        .delete(schema.appearances)
        .where(eq(schema.appearances.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  toggleFavorite: defineAction({
    description:
      "出演登録のお気に入りをid指定で付け外しする（付ける場合はレベル2=好き、外す場合はレベル0）。レベル指定はsetFavoriteLevelを使う。",
    request: z.object({ id: z.number().int().positive(), isFavorite: z.boolean() }),
    response: z.object({
      ok: z.literal(true),
      isFavorite: z.boolean(),
      favoriteLevel: z.number(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; isFavorite: boolean; favoriteLevel: number }> {
      const favoriteLevel = args.isFavorite ? 2 : 0;
      await ctx
        .db<typeof schema>()
        .update(schema.appearances)
        .set({ isFavorite: args.isFavorite, favoriteLevel, updatedAt: new Date() })
        .where(eq(schema.appearances.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, isFavorite: args.isFavorite, favoriteLevel };
    },
  }),

  setFavoriteLevel: defineAction({
    description:
      "出演登録のお気に入りレベルをid指定で設定する（0=なし、1=気になる、2=好き、3=本命）。マップのビーコンの色はこのレベルで分かれる。",
    request: z.object({
      id: z.number().int().positive(),
      favoriteLevel: z.number().int().min(0).max(3),
    }),
    response: z.object({
      ok: z.literal(true),
      isFavorite: z.boolean(),
      favoriteLevel: z.number(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; isFavorite: boolean; favoriteLevel: number }> {
      await ctx
        .db<typeof schema>()
        .update(schema.appearances)
        .set({
          favoriteLevel: args.favoriteLevel,
          isFavorite: args.favoriteLevel >= 1,
          updatedAt: new Date(),
        })
        .where(eq(schema.appearances.id, args.id));
      ctx.invalidateQueries();
      return {
        ok: true,
        isFavorite: args.favoriteLevel >= 1,
        favoriteLevel: args.favoriteLevel,
      };
    },
  }),

  setVisited: defineAction({
    description:
      "出演登録の「見た」チェックをid指定で付け外しする（作戦タブの進捗用）。付けると現在時刻が入り、外すとnullに戻る。",
    request: z.object({ id: z.number().int().positive(), visited: z.boolean() }),
    response: z.object({
      ok: z.literal(true),
      visitedAt: z.string().nullable(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; visitedAt: string | null }> {
      const visitedAt = args.visited ? new Date() : null;
      await ctx
        .db<typeof schema>()
        .update(schema.appearances)
        .set({ visitedAt, updatedAt: new Date() })
        .where(eq(schema.appearances.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, visitedAt: visitedAt ? visitedAt.toISOString() : null };
    },
  }),

  importAppearances: defineAction({
    description:
      "収集した出演情報をまとめて投入する。名前+ブース+出演日+開始時刻が同じ既存行は更新（nullの項目は既存値を残し、お気に入りレベルは下げない）、なければ追加。favoriteLevelは0=なし/1=気になる/2=好き/3=本命。未発表の日時・ブース番号は推測せずnull、出典URLと確認済み/未確認（status）を必ず付けること。メインステージの出演はboothNameを「メインステージ」、hallを「イベントホール」にすると会場マップのイベントホール位置にピンが立つ。",
    request: z.object({
      items: z.array(appearanceInput).min(1).max(200),
      updateExisting: z.boolean().default(true),
    }),
    response: z.object({
      inserted: z.number(),
      updated: z.number(),
      skipped: z.number(),
      total: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.appearances);
      const byKey = new Map(existing.map((row) => [naturalKey(row), row]));
      let inserted = 0;
      let updated = 0;
      let skipped = 0;
      for (const item of args.items) {
        const key = naturalKey(item);
        const match = byKey.get(key);
        if (!match) {
          const [row] = await db
            .insert(schema.appearances)
            .values({ ...withFavorite(item), updatedAt: new Date() })
            .returning();
          if (row) byKey.set(key, row);
          inserted += 1;
        } else if (!args.updateExisting) {
          skipped += 1;
        } else {
          // Merge: non-null incoming fields win, nulls keep stored values,
          // and an import never clears the user's favorite star.
          const merged = {
            personName: item.personName ?? match.personName,
            boothName: item.boothName,
            hall: item.hall ?? match.hall,
            boothNumber: item.boothNumber ?? match.boothNumber,
            eventDate: item.eventDate ?? match.eventDate,
            startTime: item.startTime ?? match.startTime,
            endTime: item.endTime ?? match.endTime,
            eventTitle: item.eventTitle ?? match.eventTitle,
            note: item.note ?? match.note,
            sourceUrl: item.sourceUrl ?? match.sourceUrl,
            status: item.status,
            // An import never lowers the user's favorite level.
            favoriteLevel: Math.max(match.favoriteLevel, favoriteFields(item).favoriteLevel),
            isFavorite:
              Math.max(match.favoriteLevel, favoriteFields(item).favoriteLevel) >= 1,
            updatedAt: new Date(),
          };
          await db
            .update(schema.appearances)
            .set(merged)
            .where(eq(schema.appearances.id, match.id));
          byKey.set(key, { ...match, ...merged });
          updated += 1;
        }
      }
      const total = (await db.select({ id: schema.appearances.id }).from(schema.appearances)).length;
      ctx.invalidateQueries();
      return { inserted, updated, skipped, total };
    },
  }),

  seedInitialData: defineAction({
    description:
      "初期データ（確認済み6件）を、登録が空のときだけ投入する。既にデータがあれば何もしない。",
    request: z.object({}),
    response: z.object({ inserted: z.number(), total: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select({ id: schema.appearances.id }).from(schema.appearances);
      if (existing.length > 0) {
        return { inserted: 0, total: existing.length };
      }
      await db
        .insert(schema.appearances)
        .values(SEED.map((row) => ({ ...withFavorite(row), updatedAt: new Date() })));
      ctx.invalidateQueries();
      return { inserted: SEED.length, total: SEED.length };
    },
  }),
} satisfies ActionsModule;
