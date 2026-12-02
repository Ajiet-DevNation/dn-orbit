-- Store every USN the way the app now writes it: uppercase, no spaces.
-- Data only; no rows are added or removed.
UPDATE "users"
SET "usn" = upper(regexp_replace("usn", '\s', '', 'g'))
WHERE "usn" IS NOT NULL
  AND "usn" <> upper(regexp_replace("usn", '\s', '', 'g'));

UPDATE "registrations"
SET "usn" = upper(regexp_replace("usn", '\s', '', 'g'))
WHERE "usn" IS NOT NULL
  AND "usn" <> upper(regexp_replace("usn", '\s', '', 'g'));

UPDATE "recruitment_applications"
SET "usn" = upper(regexp_replace("usn", '\s', '', 'g'))
WHERE "usn" <> upper(regexp_replace("usn", '\s', '', 'g'));

UPDATE "pending_registrations"
SET "usn" = upper(regexp_replace("usn", '\s', '', 'g'))
WHERE "usn" IS NOT NULL
  AND "usn" <> upper(regexp_replace("usn", '\s', '', 'g'));
