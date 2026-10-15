import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsDefined, IsInt, IsObject, IsOptional, IsString, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';

class BulkIdsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ArrayUnique()
  @IsInt({ each: true }) @Min(1, { each: true }) ids!: number[];
}
export class DescriptionDataDto {
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
}
export class BulkDescriptionDto extends BulkIdsDto {
  @IsDefined() @IsObject() @ValidateNested() @Type(() => DescriptionDataDto) data!: DescriptionDataDto;
}
export class OutletMetadataDto extends DescriptionDataDto {
  @ValidateIf((_object, value) => value !== undefined) @IsBoolean() defective?: boolean;
}
export class BulkOutletMetadataDto extends BulkIdsDto {
  @IsDefined() @IsObject() @ValidateNested() @Type(() => OutletMetadataDto) data!: OutletMetadataDto;
}
