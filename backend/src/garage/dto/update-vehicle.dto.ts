import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class UpdateVehicleDto {
  @IsString()
  @MinLength(3)
  @MaxLength(40)
  plate: string;

  @IsString()
  @MinLength(1)
  branchId: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  inspectionExpiresAt: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  licenseExpiresAt: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  medicalExamExpiresAt: string;

  @IsString()
  @MinLength(11)
  @MaxLength(20)
  snils: string;
}
