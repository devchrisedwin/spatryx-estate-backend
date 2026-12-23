-- CreateEnum
CREATE TYPE "IncidentResolutionType" AS ENUM ('SELF_RESOLVED', 'TECHNICALLY_RESOLVED');

-- AlterEnum
ALTER TABLE "Incident" ALTER COLUMN "status" DROP DEFAULT;

CREATE TYPE "IncidentStatus_new" AS ENUM ('UNRESOLVED', 'RESOLVED');

ALTER TABLE "Incident"
ALTER COLUMN "status" TYPE "IncidentStatus_new"
USING (
  CASE
    WHEN "status"::text = 'RESOLVED' THEN 'RESOLVED'
    ELSE 'UNRESOLVED'
  END
)::"IncidentStatus_new";

ALTER TABLE "Incident" ALTER COLUMN "status" SET DEFAULT 'UNRESOLVED';

DROP TYPE "IncidentStatus";

ALTER TYPE "IncidentStatus_new" RENAME TO "IncidentStatus";

-- AlterTable
ALTER TABLE "Incident" ADD COLUMN "resolutionType" "IncidentResolutionType";

UPDATE "Incident"
SET "resolutionType" = CASE
  WHEN "autoResolved" THEN 'SELF_RESOLVED'::"IncidentResolutionType"
  ELSE 'TECHNICALLY_RESOLVED'::"IncidentResolutionType"
END
WHERE "status" = 'RESOLVED' AND "resolvedAt" IS NOT NULL;

ALTER TABLE "Incident" DROP COLUMN "autoResolved";
