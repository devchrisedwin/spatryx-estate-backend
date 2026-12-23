-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('OPEN', 'RESOLVED', 'IGNORED');

-- CreateEnum
CREATE TYPE "IncidentSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "IncidentCategory" AS ENUM ('INTERNAL', 'VALIDATION', 'AUTH', 'PERMISSION', 'NOT_FOUND', 'CONFLICT', 'RATE_LIMIT', 'EXTERNAL', 'DATABASE');

-- CreateTable
CREATE TABLE "Incident" (
    "id" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "actionKey" TEXT NOT NULL,
    "category" "IncidentCategory" NOT NULL,
    "severity" "IncidentSeverity" NOT NULL DEFAULT 'MEDIUM',
    "status" "IncidentStatus" NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "code" TEXT,
    "method" TEXT,
    "path" TEXT,
    "statusCode" INTEGER,
    "environment" TEXT NOT NULL,
    "occurrenceCount" INTEGER NOT NULL DEFAULT 1,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastRequestId" TEXT,
    "actorType" TEXT,
    "actorId" UUID,
    "affectedUserId" UUID,
    "metadata" JSONB,
    "stackTrace" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" UUID,
    "resolutionNote" TEXT,
    "autoResolved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IncidentEvent" (
    "id" UUID NOT NULL,
    "incidentId" UUID NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'OCCURRENCE',
    "requestId" TEXT,
    "actorType" TEXT,
    "actorId" UUID,
    "statusCode" INTEGER,
    "message" TEXT NOT NULL,
    "metadata" JSONB,
    "stackTrace" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IncidentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Incident_fingerprint_key" ON "Incident"("fingerprint");

-- CreateIndex
CREATE INDEX "Incident_status_lastSeenAt_idx" ON "Incident"("status", "lastSeenAt");

-- CreateIndex
CREATE INDEX "Incident_category_lastSeenAt_idx" ON "Incident"("category", "lastSeenAt");

-- CreateIndex
CREATE INDEX "Incident_severity_lastSeenAt_idx" ON "Incident"("severity", "lastSeenAt");

-- CreateIndex
CREATE INDEX "Incident_actionKey_status_idx" ON "Incident"("actionKey", "status");

-- CreateIndex
CREATE INDEX "Incident_affectedUserId_idx" ON "Incident"("affectedUserId");

-- CreateIndex
CREATE INDEX "IncidentEvent_incidentId_occurredAt_idx" ON "IncidentEvent"("incidentId", "occurredAt");

-- CreateIndex
CREATE INDEX "IncidentEvent_occurredAt_idx" ON "IncidentEvent"("occurredAt");

-- AddForeignKey
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_affectedUserId_fkey" FOREIGN KEY ("affectedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncidentEvent" ADD CONSTRAINT "IncidentEvent_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "Incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;
