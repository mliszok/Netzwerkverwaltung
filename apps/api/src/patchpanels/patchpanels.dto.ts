import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const HEX_COLOR_MESSAGE = 'Farbe muss als Hex-Wert angegeben werden (z.B. #ff9800).';

// Optionale Dose je Patchfeld-Port beim Anlegen: entweder eine bestehende Dose
// verknuepfen (outletId) oder eine neue mit Beschriftung anlegen (label [+ roomId]).
class PanelOutletDto {
  @IsInt() @Min(1) portNumber!: number;
  @IsOptional() @IsString() @MaxLength(100) label?: string;
  @IsOptional() @IsInt() outletId?: number;
  @IsOptional() @IsInt() roomId?: number;
}
export class CreatePatchPanelDto {
  @IsString() @MaxLength(100) name!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsIn(['COPPER', 'FIBER']) medium?: 'COPPER' | 'FIBER';
  @IsOptional() @IsInt() rackId?: number;
  @IsOptional() @IsInt() @Min(1) rackPosition?: number;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() @Min(1) @Max(512) portCount?: number;
  // Optional: direkt Dosen mit anlegen/verknuepfen (Port-Nr -> Dose).
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(512)
  @ValidateNested({ each: true })
  @Type(() => PanelOutletDto)
  outlets?: PanelOutletDto[];
}
export class UpdatePatchPanelDto {
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @IsIn(['COPPER', 'FIBER']) medium?: 'COPPER' | 'FIBER';
  // null = aus dem Rack lösen (siehe „verbaut"-Schutz in update()).
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() @Min(1) rackPosition?: number | null;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() @Min(1) @Max(512) portCount?: number;
}
export class LinkPortDto {
  @IsOptional() @IsInt() outletId?: number | null;
}
export class LinkPanelPortDto {
  // null loest die LWL-/Patchfeld-Strecke; sonst die Ziel-Patchfeld-Port-ID.
  @IsOptional() @IsInt() targetPortId?: number | null;
}
export class UpdatePanelPortDto {
  // null/Leerstring löscht die jeweilige Angabe.
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
  @ValidateIf((o) => o.color != null && o.color !== '')
  @IsString()
  @Matches(HEX_COLOR, { message: HEX_COLOR_MESSAGE })
  color?: string | null;
  @IsOptional() @IsBoolean() foreignUse?: boolean;
}
/** Massen-Patchung: Panel-Ports from..to 1:1 auf die Switch-Ports ab switchPortStart. */
export class BulkPatchDto {
  @IsInt() switchId!: number;
  @IsInt() @Min(1) panelPortFrom!: number;
  @IsInt() @Min(1) panelPortTo!: number;
  // 1-basierter Index in der Portreihenfolge des Switches (nur Daten-/LAN-Ports).
  @IsInt() @Min(1) switchPortStart!: number;
  @IsOptional() @IsBoolean() dryRun?: boolean;
}
export class AssignOutletNewDto {
  @IsString() @MaxLength(100) label!: string;
  @IsInt() roomId!: number;
}
class AssignOutletItemDto {
  @IsInt() @Min(1) number!: number;
  @IsOptional() @IsInt() outletId?: number;
  @IsOptional() @ValidateNested() @Type(() => AssignOutletNewDto) newOutlet?: AssignOutletNewDto;
}
/** Massen-Zuordnung von Dosen zu Panel-Ports (bestehende verknuepfen oder neue anlegen). */
export class AssignOutletsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => AssignOutletItemDto)
  items!: AssignOutletItemDto[];
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export type BulkRowStatus = 'ok' | 'conflict' | 'skipped';
export interface BulkPatchRow {
  panelPortNumber: number;
  switchPortId: number | null;
  switchPortName: string | null;
  status: BulkRowStatus;
  reason?: string;
}
export interface AssignOutletRow {
  panelPortNumber: number;
  outletId: number | null;
  outletLabel: string | null;
  status: BulkRowStatus;
  reason?: string;
}
