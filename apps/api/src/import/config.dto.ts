import { IsBoolean, IsIn, IsObject, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { CONFIG_FORMATS, MAX_CONFIG_BYTES, type ConfigFormat } from './config-types';

export class ConfigImportDto {
  @IsIn(CONFIG_FORMATS) format!: ConfigFormat;
  @IsString() @MaxLength(MAX_CONFIG_BYTES) configuration!: string;
  @IsBoolean() createMissingVlans!: boolean;
  @IsBoolean() updateVlanNames!: boolean;
  @IsBoolean() replaceTaggedVlans!: boolean;
  @IsBoolean() includeVlans!: boolean;
  @IsOptional() @IsObject() portMap?: Record<string, number>;
}
export class ApplyConfigDto extends ConfigImportDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) previewToken!: string;
}
