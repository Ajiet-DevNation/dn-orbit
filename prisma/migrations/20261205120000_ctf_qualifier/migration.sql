-- CTF 2.0 online qualifier: window, captures, hints and play links.

-- CreateTable
CREATE TABLE "qualifiers" (
    "event_id" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "seats" INTEGER NOT NULL DEFAULT 12,
    "locks" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[],

    CONSTRAINT "qualifiers_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "qualifier_solves" (
    "id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "lock" INTEGER NOT NULL,
    "points" INTEGER NOT NULL,
    "solved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "solved_by" TEXT,
    "granted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "qualifier_solves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qualifier_hints" (
    "id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "lock" INTEGER NOT NULL,
    "cost" INTEGER NOT NULL,
    "taken_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qualifier_hints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qualifier_links" (
    "id" TEXT NOT NULL,
    "registration_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qualifier_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "qualifier_solves_solved_by_idx" ON "qualifier_solves"("solved_by");

-- CreateIndex
CREATE UNIQUE INDEX "qualifier_solves_team_id_lock_key" ON "qualifier_solves"("team_id", "lock");

-- CreateIndex
CREATE UNIQUE INDEX "qualifier_hints_team_id_lock_key" ON "qualifier_hints"("team_id", "lock");

-- CreateIndex
CREATE UNIQUE INDEX "qualifier_links_token_hash_key" ON "qualifier_links"("token_hash");

-- CreateIndex
CREATE INDEX "qualifier_links_registration_id_idx" ON "qualifier_links"("registration_id");

-- AddForeignKey
ALTER TABLE "qualifiers" ADD CONSTRAINT "qualifiers_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qualifier_solves" ADD CONSTRAINT "qualifier_solves_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "event_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qualifier_solves" ADD CONSTRAINT "qualifier_solves_solved_by_fkey" FOREIGN KEY ("solved_by") REFERENCES "registrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qualifier_hints" ADD CONSTRAINT "qualifier_hints_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "event_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qualifier_links" ADD CONSTRAINT "qualifier_links_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "registrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

