-- Club test teams for the CTF qualifier (lib/qualifier-player.ts).
ALTER TABLE "event_teams" ADD COLUMN "is_test" BOOLEAN NOT NULL DEFAULT false;

-- Their own rehearsal window; null = any time before the real end.
ALTER TABLE "qualifiers" ADD COLUMN "test_starts_at" TIMESTAMP(3);
ALTER TABLE "qualifiers" ADD COLUMN "test_ends_at" TIMESTAMP(3);
