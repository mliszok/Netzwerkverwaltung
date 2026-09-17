import { decryptSecret, encryptSecret } from '../crypto/secret-crypto';
import type { SnmpTarget } from '../../topology/snmp-lldp';

// Gemeinsame Logik fuer SNMP-Zugangsdaten, genutzt von Switch (eigene Daten) und
// SnmpDefault (Mandanten-Standard). Beide verwenden dieselben Spaltennamen.

export interface SnmpConfigInput {
  version: 'v2c' | 'v3';
  port?: number;
  community?: string; // v2c, Klartext
  securityName?: string;
  authProto?: string;
  authKey?: string; // Klartext
  privProto?: string;
  privKey?: string; // Klartext
}

// Spaltennamen wie in Switch/SnmpDefault.
export interface SnmpRecord {
  snmpVersion: string | null;
  snmpPort: number;
  snmpCommunityEnc: string | null;
  snmpV3SecurityName: string | null;
  snmpV3AuthProto: string | null;
  snmpV3AuthKeyEnc: string | null;
  snmpV3PrivProto: string | null;
  snmpV3PrivKeyEnc: string | null;
}

// Alle SNMP-Felder geleert (zum Entfernen einer Konfiguration).
export const SNMP_CLEARED: SnmpRecord = {
  snmpVersion: null,
  snmpPort: 161,
  snmpCommunityEnc: null,
  snmpV3SecurityName: null,
  snmpV3AuthProto: null,
  snmpV3AuthKeyEnc: null,
  snmpV3PrivProto: null,
  snmpV3PrivKeyEnc: null,
};

/**
 * Baut das Prisma-Update-Objekt aus einer Eingabe. Leer gelassene Secret-Felder
 * werden NICHT gesetzt (bestehender Wert bleibt erhalten).
 */
export function buildSnmpData(dto: SnmpConfigInput): Record<string, unknown> {
  const data: Record<string, unknown> = { snmpVersion: dto.version, snmpPort: dto.port ?? 161 };
  if (dto.version === 'v3') {
    data.snmpV3SecurityName = dto.securityName ?? null;
    data.snmpV3AuthProto = dto.authProto ?? null;
    data.snmpV3PrivProto = dto.privProto ?? null;
    if (dto.authKey) data.snmpV3AuthKeyEnc = encryptSecret(dto.authKey);
    if (dto.privKey) data.snmpV3PrivKeyEnc = encryptSecret(dto.privKey);
    data.snmpCommunityEnc = null; // v2c-Secret verwerfen
  } else {
    if (dto.community) data.snmpCommunityEnc = encryptSecret(dto.community);
    data.snmpV3SecurityName = null;
    data.snmpV3AuthProto = null;
    data.snmpV3PrivProto = null;
    data.snmpV3AuthKeyEnc = null;
    data.snmpV3PrivKeyEnc = null;
  }
  return data;
}

/** Status ohne Secrets – nur ob ein Secret hinterlegt ist. */
export function snmpStatus(r: SnmpRecord | null) {
  return {
    version: r?.snmpVersion ?? null,
    port: r?.snmpPort ?? 161,
    securityName: r?.snmpV3SecurityName ?? null,
    authProto: r?.snmpV3AuthProto ?? null,
    privProto: r?.snmpV3PrivProto ?? null,
    hasCommunity: !!r?.snmpCommunityEnc,
    hasAuthKey: !!r?.snmpV3AuthKeyEnc,
    hasPrivKey: !!r?.snmpV3PrivKeyEnc,
  };
}

/** Baut das SNMP-Ziel (mit entschluesselten Secrets) aus einem Datensatz + Host. */
export function snmpTargetFrom(r: SnmpRecord | null, host: string | null): SnmpTarget | null {
  if (!r || !r.snmpVersion || !host) return null;
  if (r.snmpVersion === 'v3') {
    if (!r.snmpV3SecurityName) return null;
    return {
      host,
      port: r.snmpPort,
      version: 'v3',
      v3: {
        securityName: r.snmpV3SecurityName,
        authProto: r.snmpV3AuthProto ?? undefined,
        authKey: r.snmpV3AuthKeyEnc ? decryptSecret(r.snmpV3AuthKeyEnc) : undefined,
        privProto: r.snmpV3PrivProto ?? undefined,
        privKey: r.snmpV3PrivKeyEnc ? decryptSecret(r.snmpV3PrivKeyEnc) : undefined,
      },
    };
  }
  // v2c ohne hinterlegte Community gilt als NICHT konfiguriert. Frueher fiel
  // der Code hier still auf die Standard-Community "public" zurueck – das
  // verschleiert Konfigurationsfehler und probiert ungewollt Default-Zugaenge.
  if (!r.snmpCommunityEnc) return null;
  return {
    host,
    port: r.snmpPort,
    version: 'v2c',
    community: decryptSecret(r.snmpCommunityEnc),
  };
}
