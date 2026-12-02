CREATE TABLE IF NOT EXISTS "room_pins" (
	"room_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"pins_left" integer NOT NULL,
	CONSTRAINT "room_pins_room_id_user_id_pk" PRIMARY KEY("room_id","user_id"),
	CONSTRAINT "room_pins_pins_left_check" CHECK ("room_pins"."pins_left" between 0 and 3)
);
--> statement-breakpoint
ALTER TABLE "cards" ADD COLUMN "votes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "voting" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "sort_by_votes" boolean DEFAULT false NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "room_pins" ADD CONSTRAINT "room_pins_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "room_pins" ADD CONSTRAINT "room_pins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
