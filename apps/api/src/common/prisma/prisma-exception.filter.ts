import {
  ArgumentsHost,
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

/**
 * Wandelt bekannte Prisma-Datenbankfehler in saubere HTTP-Antworten um, statt sie
 * als generischen 500 „Internal Server Error" durchschlagen zu lassen.
 * Greift projektweit (z.B. Doppelbelegung einer 1:1-Verknüpfung -> P2002 -> 409).
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Prisma');

  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();

    let mapped: HttpException | null = null;
    switch (exception.code) {
      case 'P2002': // Unique-Constraint verletzt (z.B. Dose schon zugeordnet)
        mapped = new ConflictException('Dieser Datensatz ist bereits zugeordnet oder existiert schon.');
        break;
      case 'P2025': // Datensatz für die Operation nicht gefunden
        mapped = new NotFoundException('Datensatz nicht gefunden.');
        break;
      case 'P2003': // Fremdschlüssel-Constraint verletzt
        mapped = new ConflictException('Verknüpfter Datensatz fehlt oder wird noch verwendet.');
        break;
      default:
        break;
    }

    if (!mapped) {
      this.logger.error(`Unbehandelter Prisma-Fehler ${exception.code}: ${exception.message}`);
      res.status(HttpStatus.INTERNAL_SERVER_ERROR)
        .json({ statusCode: 500, message: 'Interner Datenbankfehler.' });
      return;
    }
    res.status(mapped.getStatus()).json(mapped.getResponse());
  }
}
