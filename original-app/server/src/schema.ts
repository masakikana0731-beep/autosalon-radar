import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// One row = one companion/model appearance (or a booth whose performer is
// not announced yet, person_name NULL). Dates are the event day as
// "YYYY-MM-DD" and times are "HH:MM" wall-clock at the venue; both stay
// NULL while unannounced so the UI can show 未定/未発表 instead of a guess.
export const appearances = sqliteTable("appearances", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  personName: text("person_name"),
  boothName: text("booth_name").notNull(),
  hall: text("hall"),
  boothNumber: text("booth_number"),
  eventDate: text("event_date"),
  startTime: text("start_time"),
  endTime: text("end_time"),
  eventTitle: text("event_title"),
  note: text("note"),
  sourceUrl: text("source_url"),
  status: text("status", { enum: ["confirmed", "unconfirmed"] })
    .notNull()
    .default("unconfirmed"),
  isFavorite: integer("is_favorite", { mode: "boolean" }).notNull().default(false),
  // 0=なし, 1=気になる, 2=好き, 3=本命. is_favorite is kept in sync
  // (level >= 1) for older callers.
  favoriteLevel: integer("favorite_level").notNull().default(0),
  // When the user checked this appearance off as seen on the day
  // (作戦タブの見たチェック). NULL = not seen yet. Imports and edits
  // never clear it; only setVisited writes it.
  visitedAt: integer("visited_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
