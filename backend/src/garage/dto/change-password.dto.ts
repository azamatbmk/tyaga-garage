import { IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  declare currentPassword: string;

  @IsString()
  @MinLength(8)
  @MaxLength(256)
  declare nextPassword: string;
}
