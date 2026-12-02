ALTER TABLE "cards" ADD COLUMN "stack_id" uuid;--> statement-breakpoint
ALTER TABLE "cards" ADD COLUMN "stack_pos" integer;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "admin_id" uuid;--> statement-breakpoint
UPDATE "rooms" SET "admin_id" = "created_by";--> statement-breakpoint
ALTER TABLE "rooms" ALTER COLUMN "admin_id" SET NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "rooms" ADD CONSTRAINT "rooms_admin_id_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cards_room_stack_idx" ON "cards" USING btree ("room_id","stack_id");