import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

// Gemeinsame SNMP-DTOs fuer Switch (eigene Zugangsdaten) und Mandanten-Standard.
// Eine Felddefinition fuer beide Endpunkte; Secrets kommen im Klartext an und
// werden serverseitig verschluesselt (siehe common/snmp/snmp-credentials.ts).

export const SNMP_VERSIONS = ['v2c', 'v3'] as const;
export const SNMP_AUTH_PROTOCOLS = ['MD5', 'SHA', 'SHA224', 'SHA256', 'SHA384', 'SHA512'] as const;
export const SNMP_PRIV_PROTOCOLS = ['DES', 'AES', 'AES256', 'AES256B', 'AES256R'] as const;

export type SnmpVersion = (typeof SNMP_VERSIONS)[number];

/** Optionale Zugangsdaten-Felder (v2c: community; v3: securityName + Auth/Priv). */
export class SnmpCredentialsDto {
  @IsOptional() @IsInt() @Min(1) @Max(65535) port?: number;
  // v2c
  @IsOptional() @IsString() @MaxLength(200) community?: string;
  // v3
  @IsOptional() @IsString() @MaxLength(200) securityName?: string;
  @IsOptional() @IsIn([...SNMP_AUTH_PROTOCOLS]) authProto?: string;
  @IsOptional() @IsString() @MaxLength(200) authKey?: string;
  @IsOptional() @IsIn([...SNMP_PRIV_PROTOCOLS]) privProto?: string;
  @IsOptional() @IsString() @MaxLength(200) privKey?: string;
}

/** SNMP-Konfiguration je Switch. inherit=true: Mandanten-Standard verwenden
 *  (die uebrigen Felder werden ignoriert/geleert). */
export class SnmpConfigDto extends SnmpCredentialsDto {
  @IsOptional() @IsBoolean() inherit?: boolean;
  @IsOptional() @IsIn([...SNMP_VERSIONS]) version?: SnmpVersion;
}

/** Mandanten-weiter SNMP-Standard (Version ist Pflicht). */
export class SnmpDefaultDto extends SnmpCredentialsDto {
  @IsIn([...SNMP_VERSIONS]) version!: SnmpVersion;
}
