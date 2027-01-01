CREATE TABLE appearances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_name TEXT,
  booth_name TEXT NOT NULL,
  hall TEXT,
  booth_number TEXT,
  event_date TEXT,
  start_time TEXT,
  end_time TEXT,
  event_title TEXT,
  note TEXT,
  source_url TEXT,
  status TEXT NOT NULL DEFAULT 'unconfirmed',
  is_favorite INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
