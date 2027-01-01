import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateStaffDto {
  @IsString()
  @MinLength(2)
  @MaxLength(256)
  declare name: string;

  @IsString()
  @MinLength(1)
  declare role: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsString()
  @MinLength(8)
  @MaxLength(256)
  declare password: string;
}
