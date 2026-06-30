import { IsEmail, IsString, MinLength } from 'class-validator';
import { IsStrongPassword } from '../../common/validators/strong-password.validator';

export class LoginDto {
  @IsEmail()
  email: string;

  // Login prueft nur Bestandsdaten – hier KEINE Policy erzwingen (sonst koennten
  // sich Konten mit aelteren/kuerzeren Passwoertern nicht mehr anmelden).
  @IsString()
  @MinLength(6)
  password: string;
}

export class RegisterDto {
  @IsEmail()
  email: string;

  @IsString()
  name: string;

  @IsString()
  @IsStrongPassword()
  password: string;
}

export class RefreshDto {
  @IsString()
  refreshToken: string;
}
