import { Prisma, PrismaClient } from '@prisma/client';
import { demoPasswordHash, hashPassword } from './password.js';
import { defaultGarageDataPath, loadGarageState } from './garage-persist.js';
import {
  DEMO_BRANCHES,
  DEMO_STAFF,
  INITIAL_DRIVERS,
  INITIAL_EVENTS,
  INITIAL_FLEET,
  INITIAL_FUELINGS,
  INITIAL_JOBS,
  INITIAL_REQUESTS,
  INITIAL_TIMESHEET,
  INITIAL_WAYBILLS,
} from './seed.js';
import {
  EVENT_TYPES,
  FUEL_SOURCES,
  GUP_SCOPE_ID,
  MESSAGE_KINDS,
  STAFF_ROLES,
  STATUSES,
  TIMESHEET_TYPES,
  readOneOf,
} from './garage.types.js';
import type {
  Branch,
  Driver,
  Fueling,
  GarageEvent,
  Job,
  Request,
  StaffUser,
  TimesheetEntry,
  Vehicle,
  Waybill,
} from './garage.types.js';

export type GarageDbState = {
  branches: Branch[];
  staff: StaffUser[];
  drivers: Driver[];
  fleet: Vehicle[];
  jobs: Job[];
  requests: Request[];
  events: GarageEvent[];
  waybills: Waybill[];
  timesheet: TimesheetEntry[];
  fuelings: Fueling[];
};

export class GarageDatabase {
  private readonly prisma = new PrismaClient();

  async open(options?: { importJson?: boolean }) {
    await this.prisma.$connect();
    if ((await this.meta('seeded')) !== '1') {
      await this.save(initialState(options?.importJson === true));
      try {
        await this.prisma.schemaMeta.create({ data: { key: 'seeded', value: '1' } });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
    }
    await this.fillMissingPasswords();
    await this.fillMissingDocuments();
    await this.fillWaybillNumbers();
    await this.purgeDemoContent();
  }

  async close() {
    await this.prisma.$disconnect();
  }

  async passwordHash(staffId: string) {
    const row = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { passwordHash: true },
    });
    return row?.passwordHash || null;
  }

  async createSession(id: string, staffId: string, expiresAt: string) {
    await this.prisma.session.create({ data: { id, staffId, expiresAt } });
  }

  async readSession(id: string) {
    const row = await this.prisma.session.findUnique({ where: { id } });
    if (!row) return null;
    return { staffId: row.staffId, expiresAt: row.expiresAt };
  }

  async deleteSession(id: string) {
    await this.prisma.session.deleteMany({ where: { id } });
  }

  async deleteStaffSessions(staffId: string, keepSessionId: string | null) {
    await this.prisma.session.deleteMany({
      where: {
        staffId,
        ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
      },
    });
  }

  async insertAudit(staffId: string, action: string, detail: string, createdAt: string) {
    await this.prisma.auditLog.create({ data: { staffId, action, detail, createdAt } });
  }

  async load(): Promise<GarageDbState> {
    const [branches, staff, drivers, fleet, requests, waybills, jobs, events, timesheet, fuelings] =
      await Promise.all([
        this.prisma.branch.findMany({ orderBy: { sortOrder: 'asc' } }),
        this.prisma.staff.findMany({ orderBy: { sortOrder: 'asc' } }),
        this.prisma.driver.findMany({ orderBy: { sortOrder: 'asc' } }),
        this.prisma.vehicle.findMany({ orderBy: { sortOrder: 'asc' } }),
        this.prisma.request.findMany({ orderBy: { sortOrder: 'asc' } }),
        this.prisma.waybill.findMany({ orderBy: { sortOrder: 'asc' } }),
        this.prisma.job.findMany({ orderBy: { sortOrder: 'asc' } }),
        this.prisma.garageEvent.findMany({ orderBy: { sortOrder: 'asc' } }),
        this.prisma.timesheetEntry.findMany({ orderBy: { sortOrder: 'asc' } }),
        this.prisma.fueling.findMany({ orderBy: { sortOrder: 'asc' } }),
      ]);

    return {
      branches: branches.map((item) => ({
        id: item.id,
        name: item.name,
        legalName: item.legalName,
        address: item.address,
        phone: item.phone,
        ogrn: item.ogrn,
      })),
      staff: staff.map((item) => ({
        id: item.id,
        name: item.name,
        initials: item.initials,
        role: readOneOf(item.role, STAFF_ROLES, 'Неизвестная роль'),
        branchId: item.branchId,
      })),
      drivers: drivers.map((item) => ({
        id: item.id,
        fullName: item.fullName,
        initials: item.initials,
        licenseCategory: item.licenseCategory,
        licenseSeries: item.licenseSeries,
        licenseNumber: item.licenseNumber,
        licenseIssuedAt: item.licenseIssuedAt,
        licenseExpiresAt: item.licenseExpiresAt,
        medicalExamExpiresAt: item.medicalExamExpiresAt,
        snils: item.snils,
      })),
      fleet: fleet.map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        plate: item.plate,
        driver: item.driver,
        initials: item.initials,
        driverId: item.driverId,
        branchId: item.branchId,
        status: readOneOf(item.status, STATUSES, 'Неизвестный статус техники'),
        fuel: item.fuel,
        hours: item.hours,
        capacity: item.capacity,
        inspectionExpiresAt: item.inspectionExpiresAt,
      })),
      requests: requests.map((item) => ({
        id: item.id,
        title: item.title,
        location: item.location,
        category: item.category,
        start: item.startHour,
        end: item.endHour,
        urgent: item.urgent,
        branchId: item.branchId,
        creatorId: item.creatorId,
        preferredVehicleId: item.preferredVehicleId ?? undefined,
        preferredPlate: item.preferredPlate ?? undefined,
        assigned: item.assignedVehicleId ?? undefined,
      })),
      waybills: waybills.map((item) => ({
        id: item.id,
        number: item.number ?? 0,
        requestId: item.requestId ?? undefined,
        requestTitle: item.requestTitle ?? undefined,
        vehicleId: item.vehicleId,
        driverId: item.driverId,
        branchId: item.branchId,
        validFrom: item.validFrom,
        validTo: item.validTo,
        issuerName: item.issuerName,
        issuerAddress: item.issuerAddress,
        issuerPhone: item.issuerPhone,
        issuerOgrn: item.issuerOgrn,
        vehicleType: item.vehicleType,
        vehicleBrandModel: item.vehicleBrandModel,
        vehiclePlate: item.vehiclePlate,
        techControlAt: item.techControlAt,
        techControlResult: item.techControlResult,
        techControllerName: item.techControllerName,
        departureAt: item.departureAt,
        returnAt: item.returnAt ?? undefined,
        odometerStart: item.odometerStart,
        odometerEnd: item.odometerEnd ?? undefined,
        driverName: item.driverName,
        licenseSeries: item.licenseSeries,
        licenseNumber: item.licenseNumber,
        licenseIssuedAt: item.licenseIssuedAt,
        licenseCategory: item.licenseCategory,
        snils: item.snils,
        medicalExamAt: item.medicalExamAt,
        medicalExamResult: item.medicalExamResult,
        medicName: item.medicName,
        carriageKind: item.carriageKind,
        messageKind: readOneOf(item.messageKind, MESSAGE_KINDS, 'Неизвестный вид сообщения'),
      })),
      jobs: jobs.map((item) => ({
        id: item.id,
        vehicle: item.vehicleId,
        title: item.title,
        location: item.location,
        start: item.startHour,
        end: item.endHour,
        tone: item.tone,
      })),
      events: events.map((item) => ({
        time: item.time,
        title: item.title,
        detail: item.detail,
        type: readOneOf(item.type, EVENT_TYPES, 'Неизвестный тип события'),
        branchId: item.branchId ?? undefined,
      })),
      timesheet: timesheet.map((item) => ({
        id: item.id,
        driverId: item.driverId,
        month: item.month,
        requestId: item.requestId ?? undefined,
        hours: item.hours,
        type: readOneOf(item.type, TIMESHEET_TYPES, 'Неизвестный тип табеля'),
        note: item.note,
      })),
      fuelings: fuelings.map((item) => ({
        id: item.id,
        vehicleId: item.vehicleId,
        fueledAt: item.fueledAt,
        liters: item.liters,
        source: readOneOf(item.source, FUEL_SOURCES, 'Неизвестный источник заправки'),
        amount: item.amount ?? undefined,
      })),
    };
  }

  async save(state: GarageDbState, passwordOverrides?: ReadonlyMap<string, string>) {
    const snapshot = structuredClone(state);
    const hashes = await this.passwordHashes();
    const demoStaff = new Set(DEMO_STAFF.map((item) => item.id));
    const staffRows = snapshot.staff.map((item, sortOrder) => ({
      id: item.id,
      sortOrder,
      name: item.name,
      initials: item.initials,
      role: item.role,
      branchId: item.branchId,
      passwordHash: passwordFor(item.id, hashes, demoStaff, passwordOverrides),
    }));
    const staffIds = staffRows.map((item) => item.id);
    await this.prisma.$transaction(async (tx) => {
      await tx.fueling.deleteMany();
      await tx.timesheetEntry.deleteMany();
      await tx.job.deleteMany();
      await tx.garageEvent.deleteMany();
      await tx.waybill.deleteMany();
      await tx.request.deleteMany();
      await tx.vehicle.deleteMany();
      await tx.driver.deleteMany();
      await tx.staff.deleteMany();
      await tx.branch.deleteMany();
      await tx.session.deleteMany(
        staffIds.length ? { where: { staffId: { notIn: staffIds } } } : undefined,
      );

      if (snapshot.branches.length) {
        await tx.branch.createMany({
          data: snapshot.branches.map((item, sortOrder) => ({
            id: item.id,
            sortOrder,
            name: item.name,
            legalName: item.legalName,
            address: item.address,
            phone: item.phone,
            ogrn: item.ogrn,
          })),
        });
      }
      if (staffRows.length) {
        await tx.staff.createMany({ data: staffRows });
      }
      if (snapshot.drivers.length) {
        await tx.driver.createMany({
          data: snapshot.drivers.map((item, sortOrder) => ({
            id: item.id,
            sortOrder,
            fullName: item.fullName,
            initials: item.initials,
            licenseCategory: item.licenseCategory,
            licenseSeries: item.licenseSeries,
            licenseNumber: item.licenseNumber,
            licenseIssuedAt: item.licenseIssuedAt,
            licenseExpiresAt: item.licenseExpiresAt,
            medicalExamExpiresAt: item.medicalExamExpiresAt,
            snils: item.snils,
          })),
        });
      }
      if (snapshot.fleet.length) {
        await tx.vehicle.createMany({
          data: snapshot.fleet.map((item, sortOrder) => ({
            id: item.id,
            sortOrder,
            name: item.name,
            category: item.category,
            plate: item.plate,
            driver: item.driver,
            initials: item.initials,
            driverId: item.driverId,
            branchId: item.branchId,
            status: item.status,
            fuel: item.fuel,
            hours: item.hours,
            capacity: item.capacity,
            inspectionExpiresAt: item.inspectionExpiresAt,
          })),
        });
      }
      if (snapshot.requests.length) {
        await tx.request.createMany({
          data: snapshot.requests.map((item, sortOrder) => ({
            id: item.id,
            sortOrder,
            title: item.title,
            location: item.location,
            category: item.category,
            startHour: item.start,
            endHour: item.end,
            urgent: item.urgent,
            branchId: item.branchId,
            creatorId: item.creatorId,
            preferredVehicleId: item.preferredVehicleId ?? null,
            preferredPlate: item.preferredPlate ?? null,
            assignedVehicleId: item.assigned ?? null,
          })),
        });
      }
      if (snapshot.waybills.length) {
        await tx.waybill.createMany({
          data: snapshot.waybills.map((item, sortOrder) => ({
            id: item.id,
            sortOrder,
            vehicleId: item.vehicleId,
            driverId: item.driverId,
            branchId: item.branchId,
            validFrom: item.validFrom,
            validTo: item.validTo,
            issuerName: item.issuerName,
            issuerAddress: item.issuerAddress,
            issuerPhone: item.issuerPhone,
            issuerOgrn: item.issuerOgrn,
            vehicleType: item.vehicleType,
            vehicleBrandModel: item.vehicleBrandModel,
            vehiclePlate: item.vehiclePlate,
            techControlAt: item.techControlAt,
            techControlResult: item.techControlResult,
            techControllerName: item.techControllerName,
            departureAt: item.departureAt,
            returnAt: item.returnAt ?? null,
            odometerStart: item.odometerStart,
            odometerEnd: item.odometerEnd ?? null,
            driverName: item.driverName,
            licenseSeries: item.licenseSeries,
            licenseNumber: item.licenseNumber,
            licenseIssuedAt: item.licenseIssuedAt,
            licenseCategory: item.licenseCategory,
            snils: item.snils,
            medicalExamAt: item.medicalExamAt,
            medicalExamResult: item.medicalExamResult,
            medicName: item.medicName,
            carriageKind: item.carriageKind,
            messageKind: item.messageKind,
            requestId: item.requestId ?? null,
            requestTitle: item.requestTitle ?? null,
            number: item.number,
          })),
        });
      }
      if (snapshot.jobs.length) {
        await tx.job.createMany({
          data: snapshot.jobs.map((item, sortOrder) => ({
            id: item.id,
            sortOrder,
            vehicleId: item.vehicle,
            title: item.title,
            location: item.location,
            startHour: item.start,
            endHour: item.end,
            tone: item.tone,
          })),
        });
      }
      if (snapshot.events.length) {
        await tx.garageEvent.createMany({
          data: snapshot.events.map((item, sortOrder) => ({
            sortOrder,
            time: item.time,
            title: item.title,
            detail: item.detail,
            type: item.type,
            branchId: item.branchId ?? null,
          })),
        });
      }
      if (snapshot.timesheet.length) {
        await tx.timesheetEntry.createMany({
          data: snapshot.timesheet.map((item, sortOrder) => ({
            id: item.id,
            sortOrder,
            driverId: item.driverId,
            month: item.month,
            requestId: item.requestId ?? null,
            hours: item.hours,
            type: item.type,
            note: item.note,
          })),
        });
      }
      if (snapshot.fuelings.length) {
        await tx.fueling.createMany({
          data: snapshot.fuelings.map((item, sortOrder) => ({
            id: item.id,
            sortOrder,
            vehicleId: item.vehicleId,
            fueledAt: item.fueledAt,
            liters: item.liters,
            source: item.source,
            amount: item.amount ?? null,
          })),
        });
      }
    });
  }

  private async passwordHashes() {
    const rows = await this.prisma.staff.findMany({
      select: { id: true, passwordHash: true },
    });
    const hashes = new Map<string, string>();
    for (const row of rows) {
      if (row.passwordHash) hashes.set(row.id, row.passwordHash);
    }
    return hashes;
  }

  private async meta(key: string) {
    const row = await this.prisma.schemaMeta.findUnique({ where: { key } });
    return row?.value;
  }

  private async fillMissingPasswords() {
    if (process.env.NODE_ENV === 'production') return;
    await this.prisma.staff.updateMany({
      where: { OR: [{ passwordHash: null }, { passwordHash: '' }] },
      data: { passwordHash: demoPasswordHash() },
    });
  }

  private async fillMissingDocuments() {
    for (const driver of INITIAL_DRIVERS) {
      await this.prisma.driver.updateMany({
        where: { id: driver.id, licenseExpiresAt: '' },
        data: { licenseExpiresAt: driver.licenseExpiresAt },
      });
      await this.prisma.driver.updateMany({
        where: { id: driver.id, medicalExamExpiresAt: '' },
        data: { medicalExamExpiresAt: driver.medicalExamExpiresAt },
      });
    }
    await this.prisma.driver.updateMany({
      where: { licenseExpiresAt: '' },
      data: { licenseExpiresAt: '2028-01-01' },
    });
    await this.prisma.driver.updateMany({
      where: { medicalExamExpiresAt: '' },
      data: { medicalExamExpiresAt: '2028-01-01' },
    });

    for (const vehicle of INITIAL_FLEET) {
      await this.prisma.vehicle.updateMany({
        where: { id: vehicle.id, inspectionExpiresAt: '' },
        data: { inspectionExpiresAt: vehicle.inspectionExpiresAt },
      });
    }
    await this.prisma.vehicle.updateMany({
      where: { inspectionExpiresAt: '' },
      data: { inspectionExpiresAt: '2028-01-01' },
    });
  }

  private async fillWaybillNumbers() {
    const missing = await this.prisma.waybill.findMany({
      where: { OR: [{ number: null }, { number: { lte: 0 } }] },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, branchId: true },
    });
    if (!missing.length) return;
    const maxRows = await this.prisma.waybill.groupBy({
      by: ['branchId'],
      where: { number: { gt: 0 } },
      _max: { number: true },
    });
    const next = new Map(maxRows.map((row) => [row.branchId, row._max.number ?? 0]));
    for (const row of missing) {
      const value = (next.get(row.branchId) ?? 0) + 1;
      next.set(row.branchId, value);
      await this.prisma.waybill.update({ where: { id: row.id }, data: { number: value } });
    }
  }

  /** Убирает вымышленных сотрудников и технику, если в базе ещё только они. */
  private async purgeDemoContent() {
    if (process.env.NODE_ENV !== 'production' && process.env.GARAGE_PURGE_DEMO !== '1') {
      return;
    }
    if ((await this.meta('demo_purged')) === '1') return;

    const demoIds = new Set(DEMO_STAFF.map((item) => item.id));
    const staff = await this.prisma.staff.findMany({ select: { id: true } });
    const onlyDemo = staff.length > 0 && staff.every((row) => demoIds.has(row.id));
    const creatingAdmin = onlyDemo || staff.length === 0;
    const configured = process.env.GARAGE_ADMIN_PASSWORD?.trim() || '';
    if (creatingAdmin && process.env.NODE_ENV === 'production' && !configured) {
      throw new Error('Задайте GARAGE_ADMIN_PASSWORD — пароль первого администратора');
    }
    const password = configured || 'tyaga-demo';

    await this.prisma.$transaction(async (tx) => {
      if (onlyDemo || staff.length === 0) {
        await tx.fueling.deleteMany();
        await tx.timesheetEntry.deleteMany();
        await tx.job.deleteMany();
        await tx.garageEvent.deleteMany();
        await tx.waybill.deleteMany();
        await tx.request.deleteMany();
        await tx.vehicle.deleteMany();
        await tx.driver.deleteMany();
        await tx.session.deleteMany();
        await tx.auditLog.deleteMany();
        await tx.staff.deleteMany();
        await tx.staff.create({
          data: {
            id: 'u-admin',
            sortOrder: 0,
            name: 'Администратор',
            initials: 'АД',
            role: 'transport_chief',
            branchId: GUP_SCOPE_ID,
            passwordHash: hashPassword(password),
          },
        });
      }
      await tx.schemaMeta.deleteMany({ where: { key: 'demo_purged' } });
      await tx.schemaMeta.create({ data: { key: 'demo_purged', value: '1' } });
    });
  }
}

function initialState(importJson: boolean): GarageDbState {
  const saved = importJson ? loadGarageState(defaultGarageDataPath()) : null;
  const useSaved = Boolean(saved && !(saved.fleet.length === 0 && INITIAL_FLEET.length > 0));
  return {
    branches: DEMO_BRANCHES,
    staff: DEMO_STAFF,
    drivers: useSaved && saved ? saved.drivers : INITIAL_DRIVERS,
    fleet: useSaved && saved ? saved.fleet : INITIAL_FLEET,
    jobs: useSaved && saved ? saved.jobs : INITIAL_JOBS,
    requests: useSaved && saved ? saved.requests : INITIAL_REQUESTS,
    events: useSaved && saved ? saved.events : INITIAL_EVENTS,
    waybills: useSaved && saved ? saved.waybills : INITIAL_WAYBILLS,
    timesheet: useSaved && saved ? saved.timesheet : INITIAL_TIMESHEET,
    fuelings: useSaved && saved ? saved.fuelings : INITIAL_FUELINGS,
  };
}

function passwordFor(
  id: string,
  hashes: Map<string, string>,
  demoStaff: Set<string>,
  overrides?: ReadonlyMap<string, string>,
) {
  const override = overrides?.get(id);
  if (override) return override;
  const existing = hashes.get(id);
  if (existing) return existing;
  if (process.env.NODE_ENV === 'production' && !demoStaff.has(id)) {
    throw new Error(`Нет пароля у сотрудника ${id}`);
  }
  return demoPasswordHash();
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
