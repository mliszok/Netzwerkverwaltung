import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsIn, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import {
  SAVED_VIEW_SCOPES,
  VIEW_NAME_MAX,
  VIEW_STATE_MAX_BYTES,
  checkViewState,
  isSavedViewScope,
  normalizeViewName,
} from './saved-view-validation';

/**
 * Gespeicherte Ansichten = benannte Filterzustaende einer Listenseite.
 *
 * Sie gehoeren immer genau einem Benutzer in genau einem Mandanten. Jeder
 * Zugriff prueft deshalb BEIDES (userId UND tenantId) – die ID aus dem Pfad ist
 * fuer sich genommen kein Nachweis, dass die Ansicht dem Aufrufer gehoert. Ein
 * fremder Datensatz fuehrt zu 404 (kein Hinweis darauf, dass es ihn gibt).
 *
 * Rollen: Ansichten sind private Filter, keine gemeinsamen Daten – deshalb ohne
 * @Roles, also fuer jede angemeldete Rolle inklusive READER.
 */

const SCOPE_MSG = { message: `scope muss einer von: ${SAVED_VIEW_SCOPES.join(', ')} sein.` };

class CreateSavedViewDto {
  @IsString() @IsIn(SAVED_VIEW_SCOPES as readonly string[], SCOPE_MSG) scope!: string;
  @IsString() @MaxLength(VIEW_NAME_MAX) name!: string;
  @IsObject() state!: Record<string, unknown>;
}

class UpdateSavedViewDto {
  @IsOptional() @IsString() @MaxLength(VIEW_NAME_MAX) name?: string;
  @IsOptional() @IsObject() state?: Record<string, unknown>;
}

/** Felder, die der Client sieht – `userId`/`tenantId` bleiben serverseitig. */
const VIEW_SELECT = {
  id: true,
  scope: true,
  name: true,
  state: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SavedViewSelect;

@Injectable()
export class SavedViewsService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}

  /** Besitzer-Schluessel: ohne beides gibt es keinen Zugriff. */
  private get owner(): { userId: number; tenantId: number } {
    const userId = this.tenant.userId;
    if (userId == null) throw new ForbiddenException('Kein Benutzerkontext vorhanden.');
    return { userId, tenantId: this.tenant.requireTenantId() };
  }

  private requireScope(scope: unknown): string {
    if (!isSavedViewScope(scope)) {
      throw new BadRequestException(`Unbekannte Seite. Erlaubt: ${SAVED_VIEW_SCOPES.join(', ')}.`);
    }
    return scope;
  }

  private requireName(name: unknown): string {
    const clean = normalizeViewName(name);
    if (!clean) {
      throw new BadRequestException(`Name ist erforderlich (1 bis ${VIEW_NAME_MAX} Zeichen).`);
    }
    return clean;
  }

  private requireState(state: unknown): Prisma.InputJsonValue {
    const check = checkViewState(state);
    if (!check.ok) {
      throw new BadRequestException(
        check.reason === 'size'
          ? `Der Filterzustand ist zu gross (${check.bytes} Byte, erlaubt sind ${VIEW_STATE_MAX_BYTES}).`
          : 'Der Filterzustand muss ein Objekt sein.',
      );
    }
    return state as Prisma.InputJsonValue;
  }

  /** Alle Ansichten des angemeldeten Benutzers zu einer Seite. */
  findAll(scope: unknown) {
    return this.prisma.savedView.findMany({
      where: { ...this.owner, scope: this.requireScope(scope) },
      orderBy: { name: 'asc' },
      select: VIEW_SELECT,
    });
  }

  /**
   * Laedt eine Ansicht streng nach id + userId + tenantId. Basis jeder
   * Aenderung, damit weder ein fremder Benutzer noch ein Mandantenwechsel im
   * selben Konto an die Ansicht kommt.
   */
  private async findOwn(id: number) {
    const view = await this.prisma.savedView.findFirst({
      where: { id, ...this.owner },
      select: VIEW_SELECT,
    });
    if (!view) throw new NotFoundException('Ansicht nicht gefunden');
    return view;
  }

  async create(dto: CreateSavedViewDto) {
    const owner = this.owner;
    const scope = this.requireScope(dto.scope);
    const name = this.requireName(dto.name);
    const state = this.requireState(dto.state);

    // Bewusst kein stilles Upsert: Ein gleicher Name wuerde eine bestehende
    // Ansicht ohne Rueckfrage ueberschreiben. Der Client fragt stattdessen nach
    // und aktualisiert per PATCH.
    const dupe = await this.prisma.savedView.findFirst({
      where: { ...owner, scope, name },
      select: { id: true },
    });
    if (dupe) throw new ConflictException(`Eine Ansicht „${name}" existiert bereits.`);

    return this.prisma.savedView.create({
      data: { ...owner, scope, name, state },
      select: VIEW_SELECT,
    });
  }

  /** Umbenennen und/oder Zustand aktualisieren. */
  async update(id: number, dto: UpdateSavedViewDto) {
    const existing = await this.findOwn(id);
    const data: Prisma.SavedViewUncheckedUpdateInput = {};

    if (dto.name !== undefined) {
      const name = this.requireName(dto.name);
      if (name !== existing.name) {
        const dupe = await this.prisma.savedView.findFirst({
          where: { ...this.owner, scope: existing.scope, name, id: { not: id } },
          select: { id: true },
        });
        if (dupe) throw new ConflictException(`Eine Ansicht „${name}" existiert bereits.`);
      }
      data.name = name;
    }
    if (dto.state !== undefined) data.state = this.requireState(dto.state);
    if (Object.keys(data).length === 0) throw new BadRequestException('Keine Änderung angegeben.');

    return this.prisma.savedView.update({ where: { id }, data, select: VIEW_SELECT });
  }

  async remove(id: number) {
    await this.findOwn(id);
    return this.prisma.savedView.delete({ where: { id }, select: VIEW_SELECT });
  }
}

@AuditObject('SavedViews')
@Controller('saved-views')
class SavedViewsController {
  constructor(private readonly svc: SavedViewsService) {}

  @Get() findAll(@Query('scope') scope?: string) {
    return this.svc.findAll(scope);
  }
  @Post() create(@Body() dto: CreateSavedViewDto) {
    return this.svc.create(dto);
  }
  @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateSavedViewDto) {
    return this.svc.update(id, dto);
  }
  @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

@Module({
  controllers: [SavedViewsController],
  providers: [SavedViewsService],
  exports: [SavedViewsService],
})
export class SavedViewsModule {}
