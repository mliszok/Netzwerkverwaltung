import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

// Sprechende Meldungen fuer bekannte Unique-Constraints (Schluessel = alphabetisch
// sortierte Spaltennamen aus `meta.target`). Unbekannte Kombinationen erhalten
// eine generische Meldung mit den Feldnamen.
const UNIQUE_MESSAGES: Record<string, string> = {
  'hostname,tenantId': 'Ein Netzwerkknoten mit diesem Hostnamen existiert in diesem Mandanten bereits.',
  'buildingId,name': 'Eine Etage mit diesem Namen existiert in diesem Gebäude bereits.',
  'floorId,name': 'Ein Raum mit diesem Namen existiert auf dieser Etage bereits.',
  'label,roomId': 'Eine Datendose mit dieser Bezeichnung existiert in diesem Raum bereits.',
  'cidr,tenantId': 'Ein Subnetz mit diesem CIDR existiert in diesem Mandanten bereits.',
  'tenantId,vlanId': 'Diese VLAN-ID ist in diesem Mandanten bereits vergeben.',
  'ipAddress,tenantId': 'Diese IP-Adresse ist bereits reserviert.',
  'name,switchId': 'Ein Port mit diesem Namen existiert an diesem Switch bereits.',
  'number,patchPanelId': 'Diese Portnummer existiert an diesem Patchfeld bereits.',
  'portId,vlanId': 'Dieses VLAN ist an diesem Port bereits getaggt.',
  'tenantId,userId': 'Der Benutzer ist diesem Mandanten bereits zugeordnet.',
  email: 'Diese E-Mail-Adresse ist bereits vergeben.',
  name: 'Dieser Name ist bereits vergeben.',
  patchPanelPortId: 'Dieser Patchfeld-Port ist bereits mit einem Switch-Port verbunden.',
  outletId: 'Diese Datendose ist bereits einem Patchfeld-Port zugeordnet.',
  portId: 'An diesem Switch-Port ist bereits ein Gerät angeschlossen.',
  linkedPortId: 'Dieser Port ist bereits als Uplink-Gegenstelle eines anderen Ports eingetragen.',
  linkedPanelPortId: 'Dieser Patchfeld-Port ist bereits Teil einer Strecke.',
  rackId: 'Für dieses Rack existiert bereits ein Foto.',
  tenantId: 'Für diesen Mandanten existiert bereits ein SNMP-Standard.',
};

/** Liest die betroffenen Spalten eines P2002 aus `meta.target` (Array oder String). */
function uniqueFields(meta: Record<string, unknown> | undefined): string[] {
  const target = meta?.target;
  if (Array.isArray(target)) return target.filter((t): t is string => typeof t === 'string');
  if (typeof target === 'string') return [target];
  return [];
}

/**
 * Wandelt bekannte Prisma-Datenbankfehler in saubere HTTP-Antworten um, statt sie
 * als generischen 500 „Internal Server Error" durchschlagen zu lassen.
 * Greift projektweit:
 *  - P2002 (Unique-Constraint, z.B. Doppelbelegung einer 1:1-Verknüpfung oder
 *    doppelter Hostname je Mandant) -> 409 mit Feldnamen,
 *  - P2025 (Datensatz nicht gefunden) -> 404,
 *  - PrismaClientValidationError (falsch getypte Filter/Parameter, z.B.
 *    `?rackId=abc` -> NaN) -> 400 statt 500.
 * Die internen Prisma-Meldungen (enthalten Query-Details) gehen nie an den Client.
 */
@Catch(Prisma.PrismaClientKnownRequestError, Prisma.PrismaClientValidationError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Prisma');

  catch(exception: Prisma.PrismaClientKnownRequestError | Prisma.PrismaClientValidationError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof Prisma.PrismaClientValidationError) {
      // Erste aussagekräftige Zeile fürs Server-Log (die Meldung ist mehrzeilig
      // und enthält die komplette Query – nicht an den Client geben).
      const firstLine =
        exception.message
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .pop() ?? '';
      this.logger.warn(`Ungültige Prisma-Anfrage: ${firstLine}`);
      const mapped = new BadRequestException(
        'Ungültige Anfrage: Ein Parameter hat einen unerwarteten Typ oder Wert (z. B. nicht-numerische ID oder Filter).',
      );
      res.status(mapped.getStatus()).json(mapped.getResponse());
      return;
    }

    let mapped: HttpException | null = null;
    switch (exception.code) {
      case 'P2034':
        mapped = new ConflictException('Der Datenstand wurde gleichzeitig geändert. Bitte aktualisieren, die Änderung prüfen und erneut speichern.');
        break;
      case 'P2002': {
        // Unique-Constraint verletzt
        const fields = uniqueFields(exception.meta as Record<string, unknown> | undefined);
        const key = [...fields].sort().join(',');
        const message =
          UNIQUE_MESSAGES[key] ??
          (fields.length > 0
            ? `Ein Datensatz mit denselben Werten (${fields.join(', ')}) existiert bereits.`
            : 'Dieser Datensatz ist bereits zugeordnet oder existiert schon.');
        mapped = new ConflictException({
          statusCode: HttpStatus.CONFLICT,
          error: 'Conflict',
          message,
          ...(fields.length > 0 ? { fields } : {}),
        });
        break;
      }
      case 'P2025': // Datensatz für die Operation nicht gefunden
        mapped = new NotFoundException('Datensatz nicht gefunden.');
        break;
      case 'P2003': // Fremdschlüssel-Constraint verletzt
        mapped = new ConflictException('Verknüpfter Datensatz fehlt oder wird noch verwendet.');
        break;
      case 'P2000': // Wert zu lang für die Spalte
        mapped = new BadRequestException('Ein Wert ist zu lang für das Zielfeld.');
        break;
      case 'P2011': // NOT-NULL-Constraint verletzt
        mapped = new BadRequestException('Ein Pflichtfeld fehlt.');
        break;
      default:
        break;
    }

    if (!mapped) {
      this.logger.error(`Unbehandelter Prisma-Fehler ${exception.code}: ${exception.message}`);
      res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ statusCode: 500, message: 'Interner Datenbankfehler.' });
      return;
    }
    res.status(mapped.getStatus()).json(mapped.getResponse());
  }
}
