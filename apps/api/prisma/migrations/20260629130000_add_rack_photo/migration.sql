-- Optionales Rack-Foto, als Bytea direkt in der DB abgelegt (1:1 zum Rack).
CREATE TABLE "RackPhoto" (
    "id" SERIAL NOT NULL,
    "rackId" INTEGER NOT NULL,
    "mimeType" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RackPhoto_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RackPhoto_rackId_key" ON "RackPhoto"("rackId");

ALTER TABLE "RackPhoto" ADD CONSTRAINT "RackPhoto_rackId_fkey" FOREIGN KEY ("rackId") REFERENCES "Rack"("id") ON DELETE CASCADE ON UPDATE CASCADE;
