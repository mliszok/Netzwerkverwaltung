import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { MfaService } from './mfa.service';
import { SsoController } from './sso.controller';

@Module({
  imports: [PassportModule, JwtModule.register({})],
  controllers: [AuthController, SsoController],
  providers: [AuthService, JwtStrategy, MfaService],
})
export class AuthModule {}
