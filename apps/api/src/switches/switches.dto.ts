import { NodeKind, PortMedium, PortMode } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsIpv4OrEmpty } from '../common/validators/network.validator';
import { PORT_PATTERN_MAX_LENGTH } from './port-naming';
import { PORT_NAME_MAX_LENGTH, PortRowResult } from './port-rows';

// Namensschema fuer Ports: Platzhalter {n} ist Pflicht (siehe port-naming.ts).
const PORT_PATTERN_MESSAGE = 'Das Port-Namensschema muss den Platzhalter {n} enthalten (z.B. „Gi1/0/{n}").';

export class CreateSwitchDto {
  @IsString() @MaxLength(100) hostname!: string;
  // Art des Knotens: klassischer Switch (Default) oder Sophos SD-RED.
  @IsOptional() @IsIn(['SWITCH', 'SD_RED']) kind?: NodeKind;
  // Nur SD-RED: Anzahl der WAN-/Uplink-Ports (z. B. RED 20 = 1, RED 60 = 2).
  @IsOptional() @IsInt() @Min(0) @Max(4) wanPortCount?: number;
  // Nur Switch: Anzahl der SFP-/Glasfaser-Ports (die letzten N Ports werden als SFP angelegt).
  @IsOptional() @IsInt() @Min(0) @Max(8) sfpPortCount?: number;
  // Namensschema der Daten-Ports mit Platzhalter {n}; Default je Knotenart
  // (Switch „Gi1/0/{n}", SD-RED „LAN{n}").
  @IsOptional()
  @IsString()
  @MaxLength(PORT_PATTERN_MAX_LENGTH)
  @Matches(/\{n\}/, { message: PORT_PATTERN_MESSAGE })
  portNamePattern?: string;
  @IsOptional() @IsString() @MaxLength(200) vendor?: string;
  @IsOptional() @IsString() @MaxLength(200) model?: string;
  @IsOptional() @IsString() @MaxLength(200) @IsIpv4OrEmpty() managementIp?: string;
  @IsOptional() @IsString() @MaxLength(200) serialNumber?: string;
  @IsOptional() @IsString() @MaxLength(200) firmware?: string;
  @IsOptional() @IsInt() rackId?: number;
  @IsOptional() @IsInt() @Min(1) rackPosition?: number;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() @Min(0) @Max(512) portCount?: number;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
}
export class UpdateSwitchDto {
  @IsOptional() @IsString() @MaxLength(100) hostname?: string;
  @IsOptional() @IsIn(['SWITCH', 'SD_RED']) kind?: NodeKind;
  @IsOptional() @IsString() @MaxLength(200) vendor?: string;
  @IsOptional() @IsString() @MaxLength(200) model?: string;
  @IsOptional() @IsString() @MaxLength(200) @IsIpv4OrEmpty() managementIp?: string;
  @IsOptional() @IsString() @MaxLength(200) serialNumber?: string;
  @IsOptional() @IsString() @MaxLength(200) firmware?: string;
  // null = aus dem Rack lösen (siehe „verbaut"-Schutz in update()).
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() @Min(1) rackPosition?: number | null;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() @Min(0) @Max(512) portCount?: number;
  // Nur Switch: setzt die letzten N Ports auf SFP, alle übrigen auf Kupfer (Massen-Markierung).
  @IsOptional() @IsInt() @Min(0) @Max(8) sfpPortCount?: number;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
}
/** Alle Daten-/LAN-Ports nach Muster umbenennen (WAN-Ports der SD-RED bleiben). */
export class RenamePortsDto {
  @IsString()
  @MaxLength(PORT_PATTERN_MAX_LENGTH)
  @Matches(/\{n\}/, { message: PORT_PATTERN_MESSAGE })
  pattern!: string;
  // Erste Portnummer (Default 1); z.B. 0 fuer Hersteller, die bei 0 zaehlen.
  @IsOptional() @IsInt() @Min(0) startIndex?: number;
}

/** Eine Zeile der Portliste: nur uebergebene Felder werden geaendert (MaxLength wie UpdatePortDto). */
export class PortRowDto {
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
  @IsInt() id!: number;
  @IsOptional() @IsString() @MaxLength(PORT_NAME_MAX_LENGTH) name?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @IsString() @MaxLength(200) speed?: string | null;
  @IsOptional() @IsString() @MaxLength(200) duplex?: string | null;
  @IsOptional() @IsInt() vlanId?: number | null;
  @IsOptional() @IsEnum(PortMode) mode?: PortMode;
  @IsOptional() @IsEnum(PortMedium) medium?: PortMedium;
}
/** Tabellenmodus: viele Ports mit je eigenen Werten in einem Durchgang (optional als Probelauf). */
export class UpdatePortRowsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(512)
  @ValidateNested({ each: true })
  @Type(() => PortRowDto)
  items!: PortRowDto[];
  @IsOptional() @IsBoolean() dryRun?: boolean;
}
export interface UpdatePortRowsResult {
  applied: number;
  items: PortRowResult[];
}
