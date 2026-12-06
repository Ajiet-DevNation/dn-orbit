-- Club test teams for the CTF qualifier (lib/qualifier-player.ts).
ALTER TABLE "event_teams" ADD COLUMN "is_test" BOOLEAN NOT NULL DEFAULT false;
