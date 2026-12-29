import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

export class RegisterDto {
  @Transform(lower) @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(1) @MaxLength(60) name!: string;
  @IsString() @MinLength(8) @MaxLength(128) password!: string;
}

export class LoginDto {
  @Transform(lower) @IsEmail() email!: string;
  @IsString() @MaxLength(128) password!: string;
}
