import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { REQUEST_CATEGORIES } from '../seed.js';

const CATEGORIES = [...REQUEST_CATEGORIES];

export class CreateVehicleDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  declare name: string;

  @IsString()
  @IsIn(CATEGORIES)
  declare category: string;

  @IsString()
  @MinLength(3)
  @MaxLength(40)
  declare plate: string;

  @IsString()
  @MinLength(1)
  declare branchId: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  capacity?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  driverId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  driverName?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  fuel?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999_999)
  hours?: number;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  declare inspectionExpiresAt: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  licenseExpiresAt?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  medicalExamExpiresAt?: string;
}
