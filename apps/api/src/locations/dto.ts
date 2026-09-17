import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';

// Einheitliche Längenbegrenzungen (Analyse 1.4: kein MaxLength bei 5-MB-Body-Limit).
const NAME_MAX = 100;
const TEXT_MAX = 200;
const DESC_MAX = 1000;
/** Obergrenze für Massen-Anlagen (Etagen/Räume je Aufruf). */
export const LOCATION_BULK_MAX = 100;

export class CreateSiteDto {
  @IsString() @MaxLength(NAME_MAX) name!: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) address?: string;
}
export class UpdateSiteDto {
  @IsOptional() @IsString() @MaxLength(NAME_MAX) name?: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) address?: string;
}
export class ReorderSitesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsInt({ each: true }) ids!: number[];
}

export class CreateBuildingDto {
  @IsString() @MaxLength(NAME_MAX) name!: string;
  @IsInt() siteId!: number;
}
export class UpdateBuildingDto {
  @IsOptional() @IsString() @MaxLength(NAME_MAX) name?: string;
  @IsOptional() @IsInt() siteId?: number;
}

export class CreateFloorDto {
  @IsString() @MaxLength(NAME_MAX) name!: string;
  @IsOptional() @IsInt() level?: number;
  @IsInt() buildingId!: number;
}
export class UpdateFloorDto {
  @IsOptional() @IsString() @MaxLength(NAME_MAX) name?: string;
  @IsOptional() @IsInt() level?: number;
  @IsOptional() @IsInt() buildingId?: number;
}
/** Mehrere Etagen in einem Gebäude auf einmal anlegen (z.B. „EG, 1. OG, 2. OG"). */
export class BulkCreateFloorsDto {
  @IsInt() buildingId!: number;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(LOCATION_BULK_MAX)
  @IsString({ each: true })
  @MaxLength(NAME_MAX, { each: true })
  names!: string[];
  // Parallel zu `names`: numerische Etage je Eintrag, null = keine Angabe.
  // Elementprüfung (ganze Zahl oder null) erfolgt im Service.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(LOCATION_BULK_MAX)
  levels?: (number | null)[];
}

export class CreateRoomDto {
  @IsString() @MaxLength(NAME_MAX) name!: string;
  @IsOptional() @IsString() @MaxLength(DESC_MAX) description?: string;
  @IsInt() floorId!: number;
}
export class UpdateRoomDto {
  @IsOptional() @IsString() @MaxLength(NAME_MAX) name?: string;
  @IsOptional() @IsString() @MaxLength(DESC_MAX) description?: string;
  @IsOptional() @IsInt() floorId?: number;
}
/** Mehrere Räume auf einer Etage auf einmal anlegen. */
export class BulkCreateRoomsDto {
  @IsInt() floorId!: number;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(LOCATION_BULK_MAX)
  @IsString({ each: true })
  @MaxLength(NAME_MAX, { each: true })
  names!: string[];
}
