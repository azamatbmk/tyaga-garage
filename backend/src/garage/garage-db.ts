import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { DEMO_PASSWORD, demoPasswordHash, hashPassword } from './password.js';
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

export type InspectionFile = {
  id: string;
  vehicleId: string;
  mime: string;
  content: Uint8Array<ArrayBuffer>;
  uploadedBy: string;
};

export class GarageDatabase {
  readInspection(id: string) {
    return this.prisma.inspectionFile.findUnique({
      where: { id },
      select: { content: true, mime: true },
    });
  }

  private readonly prisma = new PrismaClient();
  private revision: string | null = null;

  async open(options?: { importJson?: boolean }) {
    await this.prisma.$connect();
    if ((await this.meta('seeded')) !== '1') {
      if ((await this.prisma.staff.count()) || (await this.prisma.branch.count())) {
        throw new Error('В непустой базе отсутствует отметка инициализации');
      }
      const production = process.env.NODE_ENV === 'production';
      if (production || process.env.GARAGE_PURGE_DEMO === '1') {
        await this.initializeAdmin(production);
      } else {
        const state = initialState(options?.importJson === true);
        const passwords = new Map(state.staff.map(({ id }) => [id, demoPasswordHash()]));
        await this.save(state, passwords, { seed: true });
      }
    }
    if (process.env.NODE_ENV === 'production') {
      // Не удаляем рабочие данные при переключении окружения.
      const ids = DEMO_STAFF.map(({ id }) => id);
      if (await this.prisma.staff.count({ where: { id: { in: ids } } })) {
        throw new Error('В production нельзя использовать базу с демо-сотрудниками');
      }
    }
    await this.prisma.schemaMeta.upsert({
      where: { key: 'revision' },
      create: { key: 'revision', value: randomUUID() },
      update: {},
    });
    await this.fillWaybillNumbers();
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

  async createSession(id: string, staffId: string, expiresAt: string, verifiedHash: string) {
    await this.prisma.$transaction(async (tx) => {
      // Не выдаём сеанс, если между проверкой и записью сменился пароль.
      const user = await tx.staff.updateMany({
        where: { id: staffId, passwordHash: verifiedHash },
        data: { passwordHash: verifiedHash },
      });
      if (!user.count) throw new ConflictException('Пароль изменился. Войдите заново.');
      await tx.session.deleteMany({ where: { expiresAt: { lte: new Date().toISOString() } } });
      await tx.session.create({ data: { id, staffId, expiresAt } });
    });
  }

  async readSession(id: string) {
    const row = await this.prisma.session.findUnique({ where: { id } });
    if (!row) return null;
    return { staffId: row.staffId, expiresAt: row.expiresAt };
  }

  async deleteSession(id: string) {
    await this.prisma.session.deleteMany({ where: { id } });
  }

  async load(): Promise<GarageDbState> {
    const [
      revision,
      branches,
      staff,
      drivers,
      fleet,
      requests,
      waybills,
      jobs,
      events,
      timesheet,
      fuelings,
    ] = await this.prisma.$transaction(
      [
        this.prisma.schemaMeta.findUniqueOrThrow({ where: { key: 'revision' } }),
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
      ],
      { isolationLevel: 'RepeatableRead' },
    );

    const state: GarageDbState = {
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
        inspectionId: item.inspectionId ?? undefined,
        mileage: item.mileage ?? undefined,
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
        workDate: item.workDate ?? undefined,
        branchId: item.branchId ?? undefined,
        driverName: item.driverName ?? undefined,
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
    this.revision = revision.value;
    return state;
  }

  async save(
    state: GarageDbState,
    passwordOverrides: ReadonlyMap<string, string>,
    options: {
      seed?: boolean;
      inspection?: InspectionFile;
      audit?: { staffId: string; action: string; detail: string } | null;
      revoke?: { staffId: string; keepSessionId: string | null };
    },
  ) {
    const snapshot = structuredClone(state);
    const revision = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      if (options.seed) {
        await tx.schemaMeta.create({ data: { key: 'seeded', value: '1' } });
      } else {
        if (!this.revision) throw new Error('Сначала загрузите снимок гаража');
        const result = await tx.schemaMeta.updateMany({
          where: { key: 'revision', value: this.revision },
          data: { value: revision },
        });
        if (!result.count)
          throw new ConflictException('Данные изменились. Обновите страницу и повторите.');
      }
      const existing = await tx.staff.findMany({ select: { id: true, passwordHash: true } });
      const hashes = new Map(existing.map(({ id, passwordHash }) => [id, passwordHash]));
      const staffRows = snapshot.staff.map((item, sortOrder) => ({
        id: item.id,
        sortOrder,
        name: item.name,
        initials: item.initials,
        role: item.role,
        branchId: item.branchId,
        passwordHash: passwordOverrides.get(item.id) ?? hashes.get(item.id) ?? null,
      }));
      const staffIds = staffRows.map((item) => item.id);
      if (options.inspection) {
        const file = options.inspection;
        await tx.inspectionFile.upsert({
          where: { vehicleId: file.vehicleId },
          create: file,
          update: { ...file, uploadedAt: new Date() },
        });
      }
      if (options.audit) {
        await tx.auditLog.create({
          data: { ...options.audit, createdAt: new Date().toISOString() },
        });
      }
      if (options.revoke) {
        const { staffId, keepSessionId } = options.revoke;
        await tx.session.deleteMany({
          where: { staffId, ...(keepSessionId ? { id: { not: keepSessionId } } : {}) },
        });
      }
      // При первичной загрузке не удаляем уже существующие записи.
      if (!options.seed) {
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
      }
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
            inspectionId: item.inspectionId ?? null,
            mileage: item.mileage ?? null,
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
            workDate: item.workDate ?? null,
            branchId: item.branchId ?? null,
            driverName: item.driverName ?? null,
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
    if (!options.seed) this.revision = revision;
  }

  private async meta(key: string) {
    const row = await this.prisma.schemaMeta.findUnique({ where: { key } });
    return row?.value;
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

  private async initializeAdmin(production: boolean) {
    const password = process.env.GARAGE_ADMIN_PASSWORD?.trim() || (production ? '' : DEMO_PASSWORD);
    if (
      password.length < 8 ||
      password.length > 256 ||
      (production && password === DEMO_PASSWORD)
    ) {
      throw new Error(
        'Задайте GARAGE_ADMIN_PASSWORD — пароль первого администратора (8–256 символов)',
      );
    }
    const passwordHash = hashPassword(password);
    await this.prisma.$transaction(async (tx) => {
      await tx.schemaMeta.create({ data: { key: 'seeded', value: '1' } });
      await tx.branch.createMany({
        data: DEMO_BRANCHES.map((branch, sortOrder) => ({ ...branch, sortOrder })),
      });
      await tx.staff.create({
        data: {
          id: 'u-admin',
          sortOrder: 0,
          name: 'Администратор',
          initials: 'АД',
          role: 'transport_chief',
          branchId: GUP_SCOPE_ID,
          passwordHash,
        },
      });
    });
  }
}

function initialState(importJson: boolean): GarageDbState {
  const saved = importJson ? loadGarageState(defaultGarageDataPath()) : null;
  return {
    branches: DEMO_BRANCHES,
    staff: DEMO_STAFF,
    drivers: saved ? saved.drivers : INITIAL_DRIVERS,
    fleet: saved ? saved.fleet : INITIAL_FLEET,
    jobs: saved ? saved.jobs : INITIAL_JOBS,
    requests: saved ? saved.requests : INITIAL_REQUESTS,
    events: saved ? saved.events : INITIAL_EVENTS,
    waybills: saved ? saved.waybills : INITIAL_WAYBILLS,
    timesheet: saved ? saved.timesheet : INITIAL_TIMESHEET,
    fuelings: saved ? saved.fuelings : INITIAL_FUELINGS,
  };
}
