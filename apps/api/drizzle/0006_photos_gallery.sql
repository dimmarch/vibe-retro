CREATE TABLE IF NOT EXISTS "photos" (
	"ref" text PRIMARY KEY NOT NULL,
	"author_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "photos" ADD CONSTRAINT "photos_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
INSERT INTO "photos" ("ref", "author_id", "created_at")
SELECT DISTINCT ON ("avatar_ref") "avatar_ref", "id", "updated_at"
FROM "users" WHERE "avatar_kind" = 'upload' AND "avatar_ref" ~ '^[0-9a-f-]{36}\.webp$'
ORDER BY "avatar_ref", "created_at" ASC, "id" ASC
ON CONFLICT DO NOTHING;
