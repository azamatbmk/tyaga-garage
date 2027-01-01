import type { GarageSnapshot } from "@/shared/api";

export type { GarageSnapshot };
export type Job = GarageSnapshot["jobs"][number];
export type GarageEvent = GarageSnapshot["events"][number];
export type Dispatcher = GarageSnapshot["dispatchers"][number];
export type Branch = GarageSnapshot["branches"][number];
export type StaffUser = GarageSnapshot["staff"][number];
export type Driver = GarageSnapshot["drivers"][number];
export type Waybill = GarageSnapshot["waybills"][number];
export type TimesheetEntry = GarageSnapshot["timesheet"][number];
export type Fueling = GarageSnapshot["fuelings"][number];
