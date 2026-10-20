import {
  BadGatewayException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Role } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser, type JwtUser } from '../common/decorators/current-user.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';

export interface ReleaseSummary {
  version: string;
  name?: string;
  publishedAt?: string;
  notes?: string;
  url?: string;
}

export interface UpdateJob {
  id: string;
  state: 'idle' | 'queued' | 'running' | 'success' | 'failed';
  stage?: string;
  message?: string;
  fromVersion?: string;
  toVersion?: string;
  startedAt?: string;
  finishedAt?: string;
  backupPath?: string;
}

export interface UpdateStatus {
  configured: boolean;
  currentVersion: string;
  updaterVersion?: string;
  latest?: ReleaseSummary | null;
  updateAvailable: boolean;
  lastCheckedAt?: string | null;
  job?: UpdateJob | null;
  message?: string;
}

class ApplyUpdateDto {
  @IsString()
  @Matches(/^\d+\.\d+\.\d+$/)
  version!: string;

  @IsString()
  @MinLength(1)
  currentPassword!: string;
}

class UpdateSourceDto {
  @IsIn(['official', 'custom']) mode!: 'official' | 'custom';
  @IsString() @MaxLength(201) @Matches(/^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/) repository!: string;
  @IsString() @MaxLength(255) @Matches(/^[a-z0-9][a-z0-9.-]*(?::[1-9][0-9]{0,4})?$/) registry!: string;
  @IsString() @MaxLength(255) @Matches(/^[a-z0-9]+(?:[._/-][a-z0-9]+)*$/) namespace!: string;
  @IsBoolean() verifyAttestations!: boolean;
  @IsOptional() @IsString() @MaxLength(2000) token?: string;
  @IsOptional() @IsBoolean() clearToken?: boolean;
  @IsOptional() @IsString() @Matches(/^[a-f0-9]{64}$/) expectedFingerprint?: string;
}
class SaveUpdateSourceDto extends UpdateSourceDto {
  @IsString() @MinLength(1) @MaxLength(512) currentPassword!: string;
}

@Injectable()
export class UpdaterClient {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  private enabled(): boolean {
    return this.config.get<string>('UPDATER_ENABLED', 'false').toLowerCase() === 'true';
  }

  private currentVersion(): string {
    return this.config.get<string>('APP_VERSION', 'development');
  }

  private connection(): { url: string; secret: string } | null {
    if (!this.enabled()) return null;
    const url = this.config.get<string>('UPDATER_URL', '').replace(/\/$/, '');
    const secret = this.config.get<string>('UPDATER_SHARED_SECRET', '');
    return url && secret ? { url, secret } : null;
  }

  private unavailable(message = 'Der separate Update-Dienst ist nicht eingerichtet.'): UpdateStatus {
    return {
      configured: false,
      currentVersion: this.currentVersion(),
      updateAvailable: false,
      latest: null,
      job: null,
      message,
    };
  }

  private async request(path: string, init: RequestInit = {}, timeoutMs = 10_000): Promise<unknown> {
    const connection = this.connection();
    if (!connection) throw new ServiceUnavailableException('Der separate Update-Dienst ist nicht eingerichtet.');
    let response: Response;
    try {
      response = await fetch(`${connection.url}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          'X-Updater-Token': connection.secret,
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ServiceUnavailableException('Der separate Update-Dienst ist nicht erreichbar.');
    }
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      const detail = typeof body.message === 'string' ? body.message : `HTTP ${response.status}`;
      throw new BadGatewayException(`Update-Dienst: ${detail}`);
    }
    return body;
  }

  async status(): Promise<UpdateStatus> {
    if (!this.connection()) return this.unavailable();
    try {
      return (await this.request('/v1/status')) as UpdateStatus;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) return this.unavailable(error.message);
      throw error;
    }
  }

  async check(): Promise<UpdateStatus> {
    return (await this.request('/v1/check', { method: 'POST', body: '{}' }, 120_000)) as UpdateStatus;
  }

  source() { return this.request('/v1/source'); }
  previewSource(dto: UpdateSourceDto) { return this.request('/v1/source/preview', { method: 'POST', body: JSON.stringify(dto) }, 120000); }
  async saveSource(userId: number, dto: SaveUpdateSourceDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!user || !await bcrypt.compare(dto.currentPassword, user.passwordHash)) throw new UnauthorizedException('Das aktuelle Passwort ist nicht korrekt.');
    const { currentPassword: _password, ...source } = dto;
    return this.request('/v1/source/save', { method: 'POST', body: JSON.stringify(source) }, 120000);
  }

  async apply(userId: number, dto: ApplyUpdateDto): Promise<Record<string, unknown>> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!user || !(await bcrypt.compare(dto.currentPassword, user.passwordHash))) {
      throw new UnauthorizedException('Das aktuelle Passwort ist nicht korrekt.');
    }
    const result = (await this.request(
      '/v1/update',
      { method: 'POST', body: JSON.stringify({ version: dto.version }) },
      15_000,
    )) as Record<string, unknown>;
    const job = result.job as Partial<UpdateJob> | undefined;
    return {
      ...result,
      id: typeof job?.id === 'string' ? job.id : undefined,
      fromVersion: typeof job?.fromVersion === 'string' ? job.fromVersion : this.currentVersion(),
      toVersion: typeof job?.toVersion === 'string' ? job.toVersion : dto.version,
    };
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('SystemUpdate')
@Roles(Role.ADMIN)
@Controller('system/update')
export class SystemUpdateController {
  constructor(private readonly updater: UpdaterClient) {}

  @NoAudit()
  @Get()
  status() {
    return this.updater.status();
  }

  @NoAudit() @Get('source') source() { return this.updater.source(); }
  @NoAudit() @Post('source/preview') @Throttle({ default: { ttl: 60000, limit: 6 } })
  previewSource(@Body() dto: UpdateSourceDto) { return this.updater.previewSource(dto); }
  @AuditAction('UPDATE') @AuditObject('UpdateSource', { idFrom: () => 'installation', newValueFrom: ({ result }) => (result as { source: unknown }).source })
  @Post('source/save') @Throttle({ default: { ttl: 60000, limit: 3 } })
  saveSource(@CurrentUser() user: JwtUser, @Body() dto: SaveUpdateSourceDto) { return this.updater.saveSource(user.id, dto); }

  @NoAudit()
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @HttpCode(HttpStatus.OK)
  @Post('check')
  check() {
    return this.updater.check();
  }

  @AuditAction('UPDATE')
  @AuditObject('SystemUpdate', {
    newValueFrom: ({ result }) => {
      const update = result as { fromVersion?: string; toVersion?: string };
      return { fromVersion: update.fromVersion, toVersion: update.toVersion };
    },
  })
  @Throttle({ default: { ttl: 60_000, limit: 2 } })
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('apply')
  apply(@CurrentUser() user: JwtUser, @Body() dto: ApplyUpdateDto) {
    return this.updater.apply(user.id, dto);
  }
}

@Module({
  controllers: [SystemUpdateController],
  providers: [UpdaterClient],
})
export class SystemUpdateModule {}
