-- Betriebsstatus eines Switch-Ports aus SNMP (ifOperStatus): Link aktiv/inaktiv
-- (null = noch nie abgefragt) plus Zeitpunkt der letzten Abfrage.
ALTER TABLE "Port" ADD COLUMN "linkActive" BOOLEAN;
ALTER TABLE "Port" ADD COLUMN "linkStatusAt" TIMESTAMP(3);
