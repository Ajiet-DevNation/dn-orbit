-- AlterTable
ALTER TABLE "event_teams" ADD COLUMN     "leader_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "event_teams_leader_id_key" ON "event_teams"("leader_id");

-- AddForeignKey
ALTER TABLE "event_teams" ADD CONSTRAINT "event_teams_leader_id_fkey" FOREIGN KEY ("leader_id") REFERENCES "registrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: teams made before this column record their creator only in the
-- audit feed, as `<name> created team "<team>" for "<event title>"` (see
-- app/api/events/[id]/team/route.ts). A team gets a leader only when exactly
-- one of its current members matches such a line; any other team stays
-- without one rather than get a guessed leader.
WITH matches AS (
    SELECT t."id" AS team_id, r."id" AS reg_id
    FROM "event_teams" t
    JOIN "events" e ON e."id" = t."event_id"
    JOIN "registrations" r ON r."team_id" = t."id"
    WHERE EXISTS (
        SELECT 1 FROM "audit_logs" a
        WHERE a."action" = 'team.create'
          AND a."summary" = r."name" || ' created team "' || t."name" || '" for "' || e."title" || '"'
    )
), single AS (
    SELECT team_id, min(reg_id) AS reg_id
    FROM matches
    GROUP BY team_id
    HAVING count(*) = 1
)
UPDATE "event_teams" t
SET "leader_id" = single.reg_id
FROM single
WHERE t."id" = single.team_id;
