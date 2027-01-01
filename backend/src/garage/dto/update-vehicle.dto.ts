import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class UpdateVehicleDto {
  @IsString()
  @MinLength(3)
  @MaxLength(40)
  declare plate: string;

  @IsString()
  @MinLength(1)
  declare branchId: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  declare inspectionExpiresAt: string;

  /** Водитель на момент открытия формы. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  expectedDriverId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  licenseExpiresAt?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  medicalExamExpiresAt?: string;

  @IsOptional()
  @IsString()
  @MinLength(11)
  @MaxLength(20)
  snils?: string;
}
