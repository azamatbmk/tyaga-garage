import { IsOptional, IsString, MinLength } from 'class-validator';

export class CreateStaffDto {
  @IsString()
  @MinLength(2)
  name: string;

  @IsString()
  @MinLength(1)
  role: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsString()
  @MinLength(8)
  password: string;
}
