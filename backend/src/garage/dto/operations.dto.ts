import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { TIMESHEET_TYPES, type TimesheetType } from '../garage.types.js';

export class TimesheetDto {
  @IsString()
  @MinLength(1)
  declare branchId: string;

  @IsString()
  @MinLength(1)
  declare driverId: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  declare workDate: string;

  @IsIn(TIMESHEET_TYPES)
  declare type: TimesheetType;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(24)
  declare hours: number;

  @IsInt()
  @Min(1)
  @IsOptional()
  requestId?: number;

  @IsString()
  @MaxLength(240)
  @IsOptional()
  note?: string;
}

export class MileageExpectation {
  // null означает, что при открытии формы показание отсутствовало.
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999)
  expectedMileage?: number | null;
}

export class MileageDto extends MileageExpectation {
  @IsInt()
  @Min(0)
  @Max(99_999_999)
  declare mileage: number;
}

export class InspectionDto {
  @IsOptional()
  @IsString()
  @MaxLength(36)
  expectedInspectionId?: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  declare expiresAt: string;
}
