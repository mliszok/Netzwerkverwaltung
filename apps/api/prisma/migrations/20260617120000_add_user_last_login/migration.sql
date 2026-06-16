-- Zeitpunkt des letzten erfolgreichen Logins (null = noch nie eingeloggt).
-- Dient u.a. der Erkennung des allerersten System-Logins.
ALTER TABLE "User" ADD COLUMN "lastLoginAt" TIMESTAMP(3);
