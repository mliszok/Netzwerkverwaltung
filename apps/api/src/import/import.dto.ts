import { IsBoolean, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';

// Obergrenzen fuer den CSV-Import (Ressourcenschutz, BACKLOG P1).
export const MAX_CSV_CHARS = 1_000_000; // ~1 MB Text
export const MAX_CSV_ROWS = 5000;
export const NAME_MAX = 100;
export const DESC_MAX = 1000;

export class ImportCsvDto {
  @IsString()
  @MaxLength(MAX_CSV_CHARS, { message: `CSV ist zu gross (max. ${MAX_CSV_CHARS} Zeichen).` })
  csv!: string;
  // Probelauf (geführter Workflow): nur prüfen/zählen, nichts anlegen.
  @IsOptional() @IsBoolean() dryRun?: boolean;
  @IsOptional() @IsBoolean() updateExisting?: boolean;
  @IsOptional() @IsBoolean() allowMissingRoom?: boolean;
  @IsOptional() @IsObject() columnMap?: Record<string, string>;
}

export interface ImportMessage {
  /** CSV-Zeile (1 = Kopfzeile); 0 = Meldung betrifft den gesamten Lauf. */
  line: number;
  message: string;
}

export interface ImportResult {
  total: number;
  /** Angelegte Datensätze bzw. (bei Verbindungen) umgesetzte Zeilen; im Probelauf: „würde". */
  created: number;
  updated?: number;
  skipped?: number;
  dryRun: boolean;
  errors: ImportMessage[];
  warnings: ImportMessage[];
  /** Audit-Kennungen der angelegten/geänderten Objekte („device:12", „outlet:7", „port:345"). */
  auditIds: string[];
}

export interface ConnectionsImportResult extends ImportResult {
  /** Dabei neu angelegte Datendosen. */
  createdOutlets: number;
}
