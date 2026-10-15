import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { IsStrongPassword } from '../../common/validators/strong-password.validator';

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // Login prueft nur Bestandsdaten – hier KEINE Policy erzwingen (sonst koennten
  // sich Konten mit aelteren/kuerzeren Passwoertern nicht mehr anmelden).
  @IsString()
  @MinLength(6)
  @MaxLength(512)
  password!: string;
  @IsOptional() @IsString() @MaxLength(64) otpCode?: string;
}

export class MfaPasswordDto {
  @IsString() @MaxLength(512) password!: string;
  @IsOptional() @IsString() @MaxLength(64) otpCode?: string;
}
export class MfaCodeDto {
  @IsString() @MaxLength(64) otpCode!: string;
}

export class RegisterDto {
  @IsEmail()
  email!: string;

  @IsString()
  name!: string;

  @IsString()
  @IsStrongPassword()
  password!: string;
}
