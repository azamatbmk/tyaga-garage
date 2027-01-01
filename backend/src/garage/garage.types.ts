export const STATUSES = ['working', 'ready', 'reserved', 'service'] as const;
export type Status = (typeof STATUSES)[number];

export const STAFF_ROLES = [
  'transport_chief',
  'transport_deputy',
  'senior_dispatcher',
  'dispatcher',
  'branch_chief',
  'department_head',
  'deputy',
  'mechanic',
  'master',
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const MESSAGE_KINDS = ['городское', 'пригородное', 'междугородное'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const TIMESHEET_TYPES = ['regular', 'overtime', 'weekend'] as const;
export type TimesheetType = (typeof TIMESHEET_TYPES)[number];

export const FUEL_SOURCES = ['cheque', 'program'] as const;
export type FuelSource = (typeof FUEL_SOURCES)[number];

export const EVENT_TYPES = ['arrival', 'request', 'ready'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export function isOneOf<T extends string>(value: string, allowed: readonly T[]): value is T {
  return allowed.some((item) => item === value);
}

export function readOneOf<T extends string>(value: string, allowed: readonly T[], label: string): T {
  if (isOneOf(value, allowed)) return value;
  throw new Error(`${label}: ${value}`);
}

/**
 * Привязка сотрудников аппарата ТУ РПВВ (не филиал).
 * В списке branches этого id нет.
 */
export const GUP_SCOPE_ID = 'gup';

/** Роли транспортного управления РПВВ — видят все филиалы */
export const TRANSPORT_UNIT_ROLES = [
  'transport_chief',
  'transport_deputy',
  'senior_dispatcher',
] as const satisfies readonly StaffRole[];

export function isTransportUnitRole(role: StaffRole): boolean {
  return TRANSPORT_UNIT_ROLES.some((item) => item === role);
}

export type Branch = {
  id: string;
  name: string;
  /** Полное наименование юрлица (ГУП) */
  legalName: string;
  address: string;
  phone: string;
  ogrn: string;
};

export type StaffUser = {
  id: string;
  name: string;
  initials: string;
  role: StaffRole;
  /** Филиал или GUP_SCOPE_ID для аппарата ТУ РПВВ */
  branchId: string;
};

export type Driver = {
  id: string;
  fullName: string;
  initials: string;
  licenseCategory: string;
  licenseSeries: string;
  licenseNumber: string;
  licenseIssuedAt: string;
  /** Права действуют по эту дату включительно, YYYY-MM-DD */
  licenseExpiresAt: string;
  /** Медосмотр действует по эту дату включительно, YYYY-MM-DD */
  medicalExamExpiresAt: string;
  snils: string;
};

export type Vehicle = {
  id: string;
  name: string;
  category: string;
  plate: string;
  driver: string;
  initials: string;
  driverId: string;
  branchId: string;
  status: Status;
  fuel: number;
  hours: number;
  capacity: string;
  /** Техосмотр действует по эту дату включительно, YYYY-MM-DD */
  inspectionExpiresAt: string;
  inspectionId?: string;
  mileage?: number;
};

export type Job = {
  id: number;
  vehicle: string;
  title: string;
  location: string;
  start: number;
  end: number;
  tone: string;
};

export type Request = {
  id: number;
  title: string;
  location: string;
  category: string;
  start: number;
  end: number;
  urgent: boolean;
  branchId: string;
  creatorId: string;
  /** Желаемая машина (по госномеру при создании заявки) */
  preferredVehicleId?: string;
  preferredPlate?: string;
  assigned?: string;
};

/** Путевой лист — состав сведений по приказу Минтранса № 390 */
export type Waybill = {
  id: string;
  /** Порядковый номер внутри филиала. Не переиспользуется. */
  number: number;
  /** Заявка, из которой выпущен лист. */
  requestId?: number;
  /** Снимок названия заявки на момент выпуска. */
  requestTitle?: string;
  vehicleId: string;
  driverId: string;
  branchId: string;
  /** Срок действия: начало и конец периода */
  validFrom: string;
  validTo: string;
  /** Снимок лица, оформившего лист */
  issuerName: string;
  issuerAddress: string;
  issuerPhone: string;
  issuerOgrn: string;
  /** Снимок ТС */
  vehicleType: string;
  vehicleBrandModel: string;
  vehiclePlate: string;
  /** Предрейсовый контроль ТС */
  techControlAt: string;
  techControlResult: string;
  techControllerName: string;
  /** Выпуск на линию / возврат */
  departureAt: string;
  returnAt?: string;
  /** Километраж, полные км */
  odometerStart: number;
  odometerEnd?: number;
  /** Снимок водителя */
  driverName: string;
  licenseSeries: string;
  licenseNumber: string;
  licenseIssuedAt: string;
  licenseCategory: string;
  snils: string;
  /** Медосмотр */
  medicalExamAt: string;
  medicalExamResult: string;
  medicName: string;
  /** Вид перевозки и вид сообщения */
  carriageKind: string;
  messageKind: MessageKind;
};

export type TimesheetEntry = {
  id: string;
  driverId: string;
  month: string;
  workDate?: string;
  branchId?: string;
  driverName?: string;
  requestId?: number;
  hours: number;
  type: TimesheetType;
  note: string;
};

export type Fueling = {
  id: string;
  vehicleId: string;
  fueledAt: string;
  liters: number;
  source: FuelSource;
  amount?: number;
};

export type GarageEvent = {
  time: string;
  title: string;
  detail: string;
  type: EventType;
  branchId?: string;
};

export type Dispatcher = {
  name: string;
  initials: string;
  role: string;
  color: 'violet' | 'peach' | 'mint';
};

export type GarageSnapshot = {
  demo: boolean;
  date: string;
  snapshotTime: string;
  /** Все филиалы ГУП */
  branches: Branch[];
  /** @deprecated используйте branches; оставлен для совместимости = первый филиал */
  branch: Branch;
  staff: StaffUser[];
  drivers: Driver[];
  fleet: Vehicle[];
  jobs: Job[];
  requests: Request[];
  waybills: Waybill[];
  timesheet: TimesheetEntry[];
  fuelings: Fueling[];
  events: GarageEvent[];
  dispatchers: Dispatcher[];
};
