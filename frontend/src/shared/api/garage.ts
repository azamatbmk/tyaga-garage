import { z } from "zod";
import { STAFF_ROLES } from "@/shared/config";

const Status = z.enum(["working", "ready", "reserved", "service"]);
const StaffRole = z.enum(STAFF_ROLES);

const Vehicle = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  plate: z.string(),
  driver: z.string(),
  initials: z.string(),
  driverId: z.string(),
  branchId: z.string(),
  status: Status,
  fuel: z.number(),
  hours: z.number(),
  capacity: z.string(),
  inspectionExpiresAt: z.string(),
  mileage: z.number().optional(),
  inspectionId: z.string().optional(),
});

const RequestItem = z.object({
  id: z.number(),
  title: z.string(),
  location: z.string(),
  category: z.string(),
  start: z.number(),
  end: z.number(),
  urgent: z.boolean(),
  branchId: z.string(),
  creatorId: z.string(),
  preferredVehicleId: z.string().optional(),
  preferredPlate: z.string().optional(),
  assigned: z.string().optional(),
});

const Job = z.object({
  id: z.number(),
  vehicle: z.string(),
  title: z.string(),
  location: z.string(),
  start: z.number(),
  end: z.number(),
  tone: z.string(),
});

const GarageEvent = z.object({
  time: z.string(),
  title: z.string(),
  detail: z.string(),
  type: z.enum(["arrival", "request", "ready"]),
  branchId: z.string().optional(),
});

const Dispatcher = z.object({
  name: z.string(),
  initials: z.string(),
  role: z.string(),
  color: z.enum(["violet", "peach", "mint"]),
});

const Branch = z.object({
  id: z.string(),
  name: z.string(),
  legalName: z.string(),
  address: z.string(),
  phone: z.string(),
  ogrn: z.string(),
});

const StaffUser = z.object({
  id: z.string(),
  name: z.string(),
  initials: z.string(),
  role: StaffRole,
  branchId: z.string(),
});

const Driver = z.object({
  id: z.string(),
  fullName: z.string(),
  initials: z.string(),
  licenseCategory: z.string(),
  licenseSeries: z.string(),
  licenseNumber: z.string(),
  licenseIssuedAt: z.string(),
  licenseExpiresAt: z.string(),
  medicalExamExpiresAt: z.string(),
  snils: z.string(),
});

const Waybill = z.object({
  id: z.string(),
  number: z.number(),
  requestId: z.number().optional(),
  requestTitle: z.string().optional(),
  vehicleId: z.string(),
  driverId: z.string(),
  branchId: z.string(),
  validFrom: z.string(),
  validTo: z.string(),
  issuerName: z.string(),
  issuerAddress: z.string(),
  issuerPhone: z.string(),
  issuerOgrn: z.string(),
  vehicleType: z.string(),
  vehicleBrandModel: z.string(),
  vehiclePlate: z.string(),
  techControlAt: z.string(),
  techControlResult: z.string(),
  techControllerName: z.string(),
  departureAt: z.string(),
  returnAt: z.string().optional(),
  odometerStart: z.number(),
  odometerEnd: z.number().optional(),
  driverName: z.string(),
  licenseSeries: z.string(),
  licenseNumber: z.string(),
  licenseIssuedAt: z.string(),
  licenseCategory: z.string(),
  snils: z.string(),
  medicalExamAt: z.string(),
  medicalExamResult: z.string(),
  medicName: z.string(),
  carriageKind: z.string(),
  messageKind: z.enum(["городское", "пригородное", "междугородное"]),
});

const TimesheetEntry = z.object({
  id: z.string(),
  driverId: z.string(),
  month: z.string(),
  workDate: z.string().optional(),
  branchId: z.string().optional(),
  driverName: z.string().optional(),
  requestId: z.number().optional(),
  hours: z.number(),
  type: z.enum(["regular", "overtime", "weekend"]),
  note: z.string(),
});

const Fueling = z.object({
  id: z.string(),
  vehicleId: z.string(),
  fueledAt: z.string(),
  liters: z.number(),
  source: z.enum(["cheque", "program"]),
  amount: z.number().optional(),
});

export const garageSchema = z.object({
  demo: z.boolean(),
  date: z.string(),
  snapshotTime: z.string(),
  branches: Branch.array(),
  branch: Branch,
  staff: StaffUser.array(),
  drivers: Driver.array(),
  fleet: Vehicle.array(),
  jobs: Job.array(),
  requests: RequestItem.array(),
  waybills: Waybill.array(),
  timesheet: TimesheetEntry.array(),
  fuelings: Fueling.array(),
  events: GarageEvent.array(),
  dispatchers: Dispatcher.array(),
});

export type GarageSnapshot = z.infer<typeof garageSchema>;
export type Vehicle = z.infer<typeof Vehicle>;
export type RequestItem = z.infer<typeof RequestItem>;
export type Status = z.infer<typeof Status>;
