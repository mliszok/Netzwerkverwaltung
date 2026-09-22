-- Zeitgesteuerte Topologie-Scans und benannte Filter.
--
-- Rein additiv: neue Spalten am Mandanten (alle mit Vorgabewert, der
-- Scan ist bewusst AUS) und eine neue Tabelle fuer gespeicherte Ansichten.
-- Es werden keine Daten veraendert oder geloescht; die Migration kann auf
-- einer laufenden Installation ohne Vorbereitung eingespielt werden.
--
-- SavedView.state ist bewusst JSONB ohne feste Struktur: Welche Filter eine
-- Listenseite kennt, entscheidet die Oberflaeche. Der Unique-Index haelt die
-- Namen je Benutzer, Mandant und Seite eindeutig.

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "topologyScanEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "topologyScanInterval" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "topologyScanLastRun" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SavedView" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "scope" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "state" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SavedView_tenantId_idx" ON "SavedView"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "SavedView_userId_tenantId_scope_name_key" ON "SavedView"("userId", "tenantId", "scope", "name");

-- AddForeignKey
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

