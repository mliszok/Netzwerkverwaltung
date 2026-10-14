-- Separate migration: PostgreSQL must commit the enum value before it is used.
ALTER TYPE "PortStatus" ADD VALUE 'PATCHED';
