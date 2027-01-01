import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  EVENT_TYPES,
  FUEL_SOURCES,
  MESSAGE_KINDS,
  STATUSES,
  TIMESHEET_TYPES,
  isOneOf,
} from './garage.types.js';
import type {
  Driver,
  Fueling,
  GarageEvent,
  Job,
  Request,
  TimesheetEntry,
  Vehicle,
  Waybill,
} from './garage.types.js';

export type PersistedGarageState = {
  fleet: Vehicle[];
  jobs: Job[];
  requests: Request[];
  events: GarageEvent[];
  drivers: Driver[];
  waybills: Waybill[];
  timesheet: TimesheetEntry[];
  fuelings: Fueling[];
};

/** Источник импорта при первом запуске демонстрационной базы. */
export function defaultGarageDataPath() {
  return (
    process.env.GARAGE_DATA_PATH?.trim() ||
    join(process.cwd(), 'data', 'garage.json')
  );
}

export function isGaragePersistEnabled() {
  if (process.env.NODE_ENV === 'production') return true;
  if (process.env.VITEST === 'true') {
    return process.env.GARAGE_PERSIST === '1' && Boolean(process.env.GARAGE_TEST_DATABASE_URL) &&
      process.env.DATABASE_URL === process.env.GARAGE_TEST_DATABASE_URL;
  }
  return process.env.GARAGE_PERSIST !== '0';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function loadGarageState(path: string): PersistedGarageState | null {
  if (!existsSync(path)) return null;
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!isRecord(raw)) return null;
    const fleet = parseList(raw.fleet, parseVehicle);
    const drivers = parseList(raw.drivers, parseDriver);
    const jobs = parseListOrEmpty(raw.jobs, parseJob);
    const requests = parseListOrEmpty(raw.requests, parseRequest);
    const events = parseListOrEmpty(raw.events, parseEvent);
    const waybills = parseListOrEmpty(raw.waybills, parseWaybill);
    const timesheet = parseListOrEmpty(raw.timesheet, parseTimesheet);
    const fuelings = parseListOrEmpty(raw.fuelings, parseFueling);
    if (!fleet || !drivers || !jobs || !requests || !events || !waybills || !timesheet || !fuelings) {
      return null;
    }
    if (fleet.length > 0 && drivers.length === 0) return null;

    for (const vehicle of fleet) {
      const sheet = waybills.find((item) => item.vehicleId === vehicle.id);
      if (sheet) vehicle.mileage ??= sheet.odometerEnd ?? sheet.odometerStart;
    }
    for (const entry of timesheet) {
      entry.branchId ??= requests.find((r) => r.id === entry.requestId)?.branchId;
      entry.driverName ??= drivers.find((d) => d.id === entry.driverId)?.fullName;
    }
    return { fleet, jobs, requests, events, drivers, waybills, timesheet, fuelings };
  } catch {
    return null;
  }
}

function parseList<T>(value: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const items: T[] = [];
  for (const item of value) {
    const parsed = parse(item);
    if (!parsed) return null;
    items.push(parsed);
  }
  return items;
}

function parseListOrEmpty<T>(value: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (value == null) return [];
  return parseList(value, parse);
}

function text(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' ? value : null;
}

function textOrEmpty(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  if (value == null) return '';
  return typeof value === 'string' ? value : null;
}

function finite(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function flag(record: Record<string, unknown>, key: string): boolean | null {
  const value = record[key];
  return typeof value === 'boolean' ? value : null;
}

function optionalText(record: Record<string, unknown>, key: string): string | undefined | null {
  const value = record[key];
  if (value == null) return undefined;
  return typeof value === 'string' ? value : null;
}

function optionalFinite(record: Record<string, unknown>, key: string): number | undefined | null {
  const value = record[key];
  if (value == null) return undefined;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function choice<T extends string>(
  record: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T | null {
  const value = text(record, key);
  if (value === null || !isOneOf(value, allowed)) return null;
  return value;
}

function parseDriver(value: unknown): Driver | null {
  if (!isRecord(value)) return null;
  const id = text(value, 'id');
  const fullName = text(value, 'fullName');
  const initials = text(value, 'initials');
  const licenseCategory = text(value, 'licenseCategory');
  const licenseSeries = text(value, 'licenseSeries');
  const licenseNumber = text(value, 'licenseNumber');
  const licenseIssuedAt = text(value, 'licenseIssuedAt');
  const licenseExpiresAt = textOrEmpty(value, 'licenseExpiresAt');
  const medicalExamExpiresAt = textOrEmpty(value, 'medicalExamExpiresAt');
  const snils = text(value, 'snils');
  if (
    !id ||
    fullName === null ||
    initials === null ||
    licenseCategory === null ||
    licenseSeries === null ||
    licenseNumber === null ||
    licenseIssuedAt === null ||
    licenseExpiresAt === null ||
    medicalExamExpiresAt === null ||
    snils === null
  ) {
    return null;
  }
  return {
    id,
    fullName,
    initials,
    licenseCategory,
    licenseSeries,
    licenseNumber,
    licenseIssuedAt,
    licenseExpiresAt,
    medicalExamExpiresAt,
    snils,
  };
}

function parseVehicle(value: unknown): Vehicle | null {
  if (!isRecord(value)) return null;
  const id = text(value, 'id');
  const name = text(value, 'name');
  const category = text(value, 'category');
  const plate = text(value, 'plate');
  const driver = text(value, 'driver');
  const initials = text(value, 'initials');
  const driverId = text(value, 'driverId');
  const branchId = text(value, 'branchId');
  const status = choice(value, 'status', STATUSES);
  const fuel = finite(value, 'fuel');
  const hours = finite(value, 'hours');
  const capacity = text(value, 'capacity');
  const mileage = optionalFinite(value, 'mileage');
  if (mileage === null || (mileage !== undefined && (!Number.isInteger(mileage) || mileage < 0 || mileage > 99_999_999))) return null;
  const inspectionExpiresAt = textOrEmpty(value, 'inspectionExpiresAt');
  if (
    !id ||
    name === null ||
    category === null ||
    plate === null ||
    driver === null ||
    initials === null ||
    driverId === null ||
    branchId === null ||
    status === null ||
    fuel === null ||
    hours === null ||
    capacity === null ||
    inspectionExpiresAt === null
  ) {
    return null;
  }
  return {
    id,
    name,
    category,
    plate,
    driver,
    initials,
    driverId,
    branchId,
    status,
    fuel,
    hours,
    capacity,
    inspectionExpiresAt,
    mileage,
  };
}

function parseJob(value: unknown): Job | null {
  if (!isRecord(value)) return null;
  const id = finite(value, 'id');
  const vehicle = text(value, 'vehicle');
  const title = text(value, 'title');
  const location = text(value, 'location');
  const start = finite(value, 'start');
  const end = finite(value, 'end');
  const tone = text(value, 'tone');
  if (id === null || vehicle === null || title === null || location === null || start === null || end === null || tone === null) {
    return null;
  }
  return { id, vehicle, title, location, start, end, tone };
}

function parseRequest(value: unknown): Request | null {
  if (!isRecord(value)) return null;
  const id = finite(value, 'id');
  const title = text(value, 'title');
  const location = text(value, 'location');
  const category = text(value, 'category');
  const start = finite(value, 'start');
  const end = finite(value, 'end');
  const urgent = flag(value, 'urgent');
  const branchId = text(value, 'branchId');
  const creatorId = text(value, 'creatorId');
  const preferredVehicleId = optionalText(value, 'preferredVehicleId');
  const preferredPlate = optionalText(value, 'preferredPlate');
  const assigned = optionalText(value, 'assigned');
  if (
    id === null ||
    title === null ||
    location === null ||
    category === null ||
    start === null ||
    end === null ||
    urgent === null ||
    branchId === null ||
    creatorId === null ||
    preferredVehicleId === null ||
    preferredPlate === null ||
    assigned === null
  ) {
    return null;
  }
  return {
    id,
    title,
    location,
    category,
    start,
    end,
    urgent,
    branchId,
    creatorId,
    preferredVehicleId,
    preferredPlate,
    assigned,
  };
}

function parseEvent(value: unknown): GarageEvent | null {
  if (!isRecord(value)) return null;
  const time = text(value, 'time');
  const title = text(value, 'title');
  const detail = text(value, 'detail');
  const type = choice(value, 'type', EVENT_TYPES);
  const branchId = optionalText(value, 'branchId');
  if (time === null || title === null || detail === null || type === null || branchId === null) return null;
  return { time, title, detail, type, branchId };
}

function parseTimesheet(value: unknown): TimesheetEntry | null {
  if (!isRecord(value)) return null;
  const id = text(value, 'id');
  const driverId = text(value, 'driverId');
  const month = text(value, 'month');
  const workDate = optionalText(value, 'workDate');
  const branchId = optionalText(value, 'branchId');
  const driverName = optionalText(value, 'driverName');
  if (workDate === null || branchId === null || driverName === null) return null;
  const requestId = optionalFinite(value, 'requestId');
  const hours = finite(value, 'hours');
  const type = choice(value, 'type', TIMESHEET_TYPES);
  const note = text(value, 'note');
  if (!id || driverId === null || month === null || requestId === null || hours === null || type === null || note === null) {
    return null;
  }
  return { id, driverId, month, requestId, hours, type, note, branchId, workDate, driverName };
}

function parseFueling(value: unknown): Fueling | null {
  if (!isRecord(value)) return null;
  const id = text(value, 'id');
  const vehicleId = text(value, 'vehicleId');
  const fueledAt = text(value, 'fueledAt');
  const liters = finite(value, 'liters');
  const source = choice(value, 'source', FUEL_SOURCES);
  const amount = optionalFinite(value, 'amount');
  if (!id || vehicleId === null || fueledAt === null || liters === null || source === null || amount === null) {
    return null;
  }
  return { id, vehicleId, fueledAt, liters, source, amount };
}

function parseWaybill(value: unknown): Waybill | null {
  if (!isRecord(value)) return null;
  const id = text(value, 'id');
  const number = value.number == null ? 0 : finite(value, 'number');
  const requestId = optionalFinite(value, 'requestId');
  const requestTitle = optionalText(value, 'requestTitle');
  const vehicleId = text(value, 'vehicleId');
  const driverId = text(value, 'driverId');
  const branchId = text(value, 'branchId');
  const validFrom = text(value, 'validFrom');
  const validTo = text(value, 'validTo');
  const issuerName = text(value, 'issuerName');
  const issuerAddress = text(value, 'issuerAddress');
  const issuerPhone = text(value, 'issuerPhone');
  const issuerOgrn = text(value, 'issuerOgrn');
  const vehicleType = text(value, 'vehicleType');
  const vehicleBrandModel = text(value, 'vehicleBrandModel');
  const vehiclePlate = text(value, 'vehiclePlate');
  const techControlAt = text(value, 'techControlAt');
  const techControlResult = text(value, 'techControlResult');
  const techControllerName = text(value, 'techControllerName');
  const departureAt = text(value, 'departureAt');
  const returnAt = optionalText(value, 'returnAt');
  const odometerStart = finite(value, 'odometerStart');
  const odometerEnd = optionalFinite(value, 'odometerEnd');
  const driverName = text(value, 'driverName');
  const licenseSeries = text(value, 'licenseSeries');
  const licenseNumber = text(value, 'licenseNumber');
  const licenseIssuedAt = text(value, 'licenseIssuedAt');
  const licenseCategory = text(value, 'licenseCategory');
  const snils = text(value, 'snils');
  const medicalExamAt = text(value, 'medicalExamAt');
  const medicalExamResult = text(value, 'medicalExamResult');
  const medicName = text(value, 'medicName');
  const carriageKind = text(value, 'carriageKind');
  const messageKind = choice(value, 'messageKind', MESSAGE_KINDS);
  if (
    !id ||
    number === null ||
    requestId === null ||
    requestTitle === null ||
    vehicleId === null ||
    driverId === null ||
    branchId === null ||
    validFrom === null ||
    validTo === null ||
    issuerName === null ||
    issuerAddress === null ||
    issuerPhone === null ||
    issuerOgrn === null ||
    vehicleType === null ||
    vehicleBrandModel === null ||
    vehiclePlate === null ||
    techControlAt === null ||
    techControlResult === null ||
    techControllerName === null ||
    departureAt === null ||
    returnAt === null ||
    odometerStart === null ||
    odometerEnd === null ||
    driverName === null ||
    licenseSeries === null ||
    licenseNumber === null ||
    licenseIssuedAt === null ||
    licenseCategory === null ||
    snils === null ||
    medicalExamAt === null ||
    medicalExamResult === null ||
    medicName === null ||
    carriageKind === null ||
    messageKind === null
  ) {
    return null;
  }
  return {
    id,
    number,
    requestId,
    requestTitle,
    vehicleId,
    driverId,
    branchId,
    validFrom,
    validTo,
    issuerName,
    issuerAddress,
    issuerPhone,
    issuerOgrn,
    vehicleType,
    vehicleBrandModel,
    vehiclePlate,
    techControlAt,
    techControlResult,
    techControllerName,
    departureAt,
    returnAt,
    odometerStart,
    odometerEnd,
    driverName,
    licenseSeries,
    licenseNumber,
    licenseIssuedAt,
    licenseCategory,
    snils,
    medicalExamAt,
    medicalExamResult,
    medicName,
    carriageKind,
    messageKind,
  };
}
