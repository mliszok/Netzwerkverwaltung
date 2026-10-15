import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { MfaService } from './mfa.service';
import { SsoController } from './sso.controller';
import { AccountSecurityService } from './account-security.service';
import { AccountSecurityController } from './account-security.controller';

@Module({
  imports: [PassportModule, JwtModule.register({})],
  controllers: [AuthController, SsoController, AccountSecurityController],
  providers: [AuthService, JwtStrategy, MfaService, AccountSecurityService],
})
export class AuthModule {}
