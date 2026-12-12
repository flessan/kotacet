ALTER TABLE "channel_settings" ADD COLUMN "blocked_terms" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "channel_settings" ADD COLUMN "blocked_domains" jsonb DEFAULT '[]'::jsonb NOT NULL;
