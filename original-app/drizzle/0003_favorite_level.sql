ALTER TABLE appearances ADD COLUMN favorite_level INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE appearances SET favorite_level = 2 WHERE is_favorite = 1;
