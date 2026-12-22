ALTER TABLE "rooms" ALTER COLUMN "capacity" SET DEFAULT 8;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "sfx_volume" smallint DEFAULT 85 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "voice_volume" smallint DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_sfx_volume_range" CHECK ("user_settings"."sfx_volume" between 0 and 100);--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_voice_volume_range" CHECK ("user_settings"."voice_volume" between 0 and 100);