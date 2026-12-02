-- CreateEnum
CREATE TYPE "TeamDecision" AS ENUM ('shortlisted', 'waitlisted');

-- AlterTable
ALTER TABLE "registrations" ADD COLUMN     "decision_emailed_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "event_teams" ADD COLUMN     "decided_at" TIMESTAMP(3),
ADD COLUMN     "decision" "TeamDecision";

-- Data: Capture The Flag 2.0 takes any number of teams; the organizers
-- shortlist. Only this event's cap and its "12 team slots" line change: the
-- rest of the row may have been edited in the admin panel. If that line was
-- reworded there, it is left as it is.
UPDATE "events"
SET "team_config" = jsonb_set("team_config", '{maxTeams}', 'null'::jsonb),
    "description" = replace(
        "description",
        '• 12 team slots, first come, first served',
        '• Any number of teams can register. The organizers shortlist the teams that compete and email every member'
    )
WHERE "id" = '2d5787a0-fc46-4dba-95c1-02d611b665d8'
  AND "team_config" IS NOT NULL;
