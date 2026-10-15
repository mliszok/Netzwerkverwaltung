import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Req, Res } from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser, type JwtUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { AccountSecurityService, loginContext } from './account-security.service';
import { AuthService } from './auth.service';
import { MfaPasswordDto } from './dto/auth.dto';

class RevokeSessionsDto {
  @IsIn(['one', 'others', 'all']) scope!: 'one' | 'others' | 'all';
  @IsOptional() @IsString() @MaxLength(64) sessionId?: string;
}
@NoAudit()
@Controller('auth/security')
export class AccountSecurityController {
  constructor(
    private security: AccountSecurityService,
    private auth: AuthService,
  ) {}
  @Get('current') async current(@CurrentUser() user: JwtUser) {
    const s = await this.security.current(user.id, user.sessionId);
    return { userId: user.id, absoluteExpiresAt: s.absoluteExpiresAt, expiresAt: s.expiresAt };
  }
  @Get() overview(@CurrentUser() user: JwtUser) {
    return this.security.overview(user.id, user.id, user.sessionId);
  }
  @Roles(Role.ADMIN) @Get('users') summaries() {
    return this.security.summaries();
  }
  @Roles(Role.ADMIN) @Get('users/:id') userOverview(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: JwtUser,
  ) {
    return this.security.overview(id, actor.id, actor.sessionId);
  }
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('reauth')
  @HttpCode(200)
  reauth(@Body() dto: MfaPasswordDto, @CurrentUser() actor: JwtUser, @Req() req: Request) {
    return this.auth.reauthenticate(actor.id, actor.sessionId!, dto, loginContext(req));
  }
  @Post('revoke')
  @HttpCode(200)
  async revoke(
    @Body() dto: RevokeSessionsDto,
    @CurrentUser() actor: JwtUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.security.revoke(
      actor.id,
      actor.id,
      actor.sessionId!,
      dto.scope,
      dto.sessionId,
      loginContext(req),
    );
    if (result.currentRevoked)
      res.clearCookie('nv_refresh', { httpOnly: true, secure: req.secure, sameSite: 'strict', path: '/api/auth' });
    return result;
  }
  @Roles(Role.ADMIN)
  @Post('users/:id/revoke')
  @HttpCode(200)
  async adminRevoke(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RevokeSessionsDto,
    @CurrentUser() actor: JwtUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.security.revoke(
      id,
      actor.id,
      actor.sessionId!,
      dto.scope,
      dto.sessionId,
      loginContext(req),
    );
    if (result.currentRevoked)
      res.clearCookie('nv_refresh', { httpOnly: true, secure: req.secure, sameSite: 'strict', path: '/api/auth' });
    return result;
  }
  @Roles(Role.ADMIN)
  @Post('users/:id/unlock')
  @HttpCode(200)
  unlock(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: JwtUser, @Req() req: Request) {
    return this.security.unlock(id, actor.id, actor.sessionId!, loginContext(req));
  }
}
