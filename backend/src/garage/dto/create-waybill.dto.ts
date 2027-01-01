import { MileageExpectation } from './operations.dto.js';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class CreateWaybillDto extends MileageExpectation {
  @IsInt()
  @Min(1)
  declare requestId: number;

  @IsString()
  @Matches(DATE_RE)
  declare validFrom: string;

  @IsString()
  @Matches(DATE_RE)
  declare validTo: string;

  @IsInt()
  @Min(0)
  @Max(99_999_999)
  declare odometerStart: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999)
  odometerEnd?: number | null;

  @IsOptional()
  @IsIn(['городское', 'пригородное', 'междугородное'])
  messageKind?: 'городское' | 'пригородное' | 'междугородное';
}
