-- Bind each invite to one GitHub account (numeric id never changes).
ALTER TABLE "allowlist" ADD COLUMN "github_id" TEXT;

CREATE UNIQUE INDEX "allowlist_github_id_key" ON "allowlist"("github_id");

-- Invites already used: bind them to the member who signed in with them.
-- Username first (both columns unique), then email for rows still unbound,
-- skipping any account already bound so the unique index holds.
UPDATE "allowlist" a
SET "github_id" = u."github_id"
FROM "users" u
WHERE a."github_username" IS NOT NULL
  AND lower(u."github_username") = a."github_username";

UPDATE "allowlist" a
SET "github_id" = u."github_id"
FROM "users" u
WHERE a."github_id" IS NULL
  AND a."email" IS NOT NULL
  AND lower(u."email") = a."email"
  AND NOT EXISTS (
    SELECT 1 FROM "allowlist" b WHERE b."github_id" = u."github_id"
  );
