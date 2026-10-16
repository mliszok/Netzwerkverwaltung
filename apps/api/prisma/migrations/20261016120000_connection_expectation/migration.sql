-- Bestehende Betriebsstatus und Verkabelungen unverändert erhalten.
ALTER TABLE "Device" ADD COLUMN "wiredConnectionExpected" BOOLEAN NOT NULL DEFAULT true;
