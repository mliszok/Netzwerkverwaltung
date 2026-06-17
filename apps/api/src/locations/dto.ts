import { ArrayMinSize, IsArray, IsInt, IsOptional, IsString } from 'class-validator';

export class CreateSiteDto {
  @IsString() name: string;
  @IsOptional() @IsString() address?: string;
}
export class UpdateSiteDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() address?: string;
}
export class ReorderSitesDto {
  @IsArray() @ArrayMinSize(1) @IsInt({ each: true }) ids: number[];
}

export class CreateBuildingDto {
  @IsString() name: string;
  @IsInt() siteId: number;
}
export class UpdateBuildingDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsInt() siteId?: number;
}

export class CreateFloorDto {
  @IsString() name: string;
  @IsOptional() @IsInt() level?: number;
  @IsInt() buildingId: number;
}
export class UpdateFloorDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsInt() level?: number;
  @IsOptional() @IsInt() buildingId?: number;
}

export class CreateRoomDto {
  @IsString() name: string;
  @IsOptional() @IsString() description?: string;
  @IsInt() floorId: number;
}
export class UpdateRoomDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsInt() floorId?: number;
}
