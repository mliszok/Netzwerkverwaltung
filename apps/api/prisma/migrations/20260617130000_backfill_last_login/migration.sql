-- Bestehende Benutzer als "bereits aktiv" markieren (lastLoginAt fuellen), damit
-- auf schon genutzten Systemen der Demo-Hinweis auf der Login-Seite (nur beim
-- allerersten System-Login) nicht mehr erscheint.
-- Laeuft via `migrate deploy` VOR dem Seed -> ein frisch geseedeter Admin behaelt
-- lastLoginAt = NULL und sieht den Demo-Hinweis daher beim allerersten Login.
UPDATE "User" SET "lastLoginAt" = "createdAt" WHERE "lastLoginAt" IS NULL;
