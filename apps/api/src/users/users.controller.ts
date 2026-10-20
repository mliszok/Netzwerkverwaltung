import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsArray, IsEmail, IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { IsStrongPassword } from '../common/validators/strong-password.validator';
import { UsersService } from './users.service';

class CreateUserDto {
  @IsString() name!: string;
  @IsEmail() email!: string;
  @IsString() @IsStrongPassword() password!: string;
  @IsOptional() @IsEnum(Role) role?: Role;
  @IsOptional() @IsArray() @IsInt({ each: true }) tenantIds?: number[];
  @IsOptional() @IsArray() @IsInt({ each: true }) managedSiteIds?: number[];
}

class UpdateUserDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsEnum(Role) role?: Role;
  @IsOptional() @IsString() @IsStrongPassword() password?: string;
  @IsOptional() @IsArray() @IsInt({ each: true }) tenantIds?: number[];
  @IsOptional() @IsArray() @IsInt({ each: true }) managedSiteIds?: number[];
}

// Selbst-Update: ohne Rolle (Benutzer darf seine eigene Rolle nicht ändern).
class UpdateSelfDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @IsStrongPassword() password?: string;
  // Standard-Mandant: number setzt, null entfernt die Vorauswahl.
  @IsOptional() @IsInt() defaultTenantId?: number | null;
}

// Audit-Objekttyp explizit festgelegt: UsersService.anonymize redigiert die
// Eintraege ueber objectType 'Users' – ein Umbenennen des Controllers darf das
// nicht still brechen.
@AuditObject('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  me(@CurrentUser() user: JwtUser) {
    return this.users.findOne(user.id);
  }

  @Patch('me')
  updateMe(@CurrentUser() user: JwtUser, @Body() dto: UpdateSelfDto) {
    return this.users.updateSelf(user.id, dto);
  }

  // Selbstauskunft (DSGVO Art. 15): eigene gespeicherte Daten als JSON.
  @Get('me/personal-data')
  myPersonalData(@CurrentUser() user: JwtUser) {
    return this.users.personalDataExport(user.id);
  }

  @Roles(Role.ADMIN)
  @Get()
  findAll() {
    return this.users.findAll();
  }
  @Roles(Role.ADMIN) @Get('site-options') siteOptions() { return this.users.siteOptions(); }

  @Roles(Role.ADMIN)
  @Post()
  create(@Body() dto: CreateUserDto) {
    return this.users.create(dto);
  }

  @Roles(Role.ADMIN)
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.users.findOne(id);
  }

  @Roles(Role.ADMIN)
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateUserDto, @CurrentUser() actor: JwtUser) {
    return this.users.update(id, dto, actor.id);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: JwtUser) {
    return this.users.remove(id, actor.id);
  }

  // Auskunft nach Art. 15 DSGVO über eine Person (Admin).
  @Roles(Role.ADMIN)
  @Get(':id/personal-data')
  personalData(@Param('id', ParseIntPipe) id: number) {
    return this.users.personalDataExport(id);
  }

  // Recht auf Löschung (Art. 17) via Anonymisierung. Ändert den Datensatz, daher
  // als UPDATE auditieren (nicht CREATE aus dem POST).
  @Roles(Role.ADMIN)
  @AuditAction('UPDATE')
  @HttpCode(HttpStatus.OK)
  @Post(':id/anonymize')
  anonymize(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: JwtUser) {
    return this.users.anonymize(id, actor.id);
  }
}
