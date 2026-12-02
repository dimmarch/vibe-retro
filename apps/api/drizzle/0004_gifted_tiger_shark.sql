CREATE TABLE IF NOT EXISTS "card_votes" (
	"card_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "card_votes_card_id_user_id_pk" PRIMARY KEY("card_id","user_id"),
	CONSTRAINT "card_votes_count_check" CHECK ("card_votes"."count" > 0)
);
--> statement-breakpoint
ALTER TABLE "room_pins" DROP CONSTRAINT "room_pins_pins_left_check";--> statement-breakpoint
ALTER TABLE "room_pins" ADD COLUMN "bonus" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "pins_per_user" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "max_votes_per_card" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "one_vote_per_card" boolean DEFAULT false NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "card_votes" ADD CONSTRAINT "card_votes_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "card_votes" ADD CONSTRAINT "card_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "card_votes_user_idx" ON "card_votes" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "room_pins" DROP COLUMN IF EXISTS "pins_left";--> statement-breakpoint
ALTER TABLE "room_pins" ADD CONSTRAINT "room_pins_bonus_check" CHECK ("room_pins"."bonus" >= 0);--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_pins_per_user_check" CHECK ("rooms"."pins_per_user" between 1 and 20);--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_max_votes_per_card_check" CHECK ("rooms"."max_votes_per_card" between 1 and 50);