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

export class UpdateWaybillDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999)
  expectedOdometerStart?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999)
  expectedOdometerEnd?: number | null;

  @IsOptional()
  @IsString()
  @Matches(DATE_RE)
  validFrom?: string;

  @IsOptional()
  @IsString()
  @Matches(DATE_RE)
  validTo?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999)
  odometerStart?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999)
  odometerEnd?: number | null;

  @IsOptional()
  @IsIn(['городское', 'пригородное', 'междугородное'])
  messageKind?: 'городское' | 'пригородное' | 'междугородное';
}
