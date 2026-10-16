import { IsInt, IsOptional } from 'class-validator';

export class ConfirmLinkDto {
  @IsInt() neighborLinkId!: number;
  // Optional: lokaler Port, falls die Auto-Zuordnung uneindeutig war.
  @IsOptional() @IsInt() localPortId?: number;
  // Optional: Remote-Port (Port-ID auf dem Nachbar-Switch), falls nicht auto-aufgeloest.
  @IsOptional() @IsInt() remotePortId?: number;
}
export class DismissLinkDto {
  @IsInt() neighborLinkId!: number;
}
