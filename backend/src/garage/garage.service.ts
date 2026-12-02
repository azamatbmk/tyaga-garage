import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { AssignDriverDto } from './dto/assign-driver.dto.js';
import { CreateRequestDto } from './dto/create-request.dto.js';
import { CreateVehicleDto } from './dto/create-vehicle.dto.js';
import { UpdateVehicleDto } from './dto/update-vehicle.dto.js';
import { isIsoDate, normalizeSnils, waybillDocumentProblem } from './documents.js';
import { CreateWaybillDto } from './dto/create-waybill.dto.js';
import { UpdateWaybillDto } from './dto/update-waybill.dto.js';
import {
  DEMO_BRANCH,
  DEMO_BRANCHES,
  DEMO_STAFF,
  DISPATCHERS,
  INITIAL_DRIVERS,
  INITIAL_EVENTS,
  INITIAL_FLEET,
  INITIAL_FUELINGS,
  INITIAL_JOBS,
  INITIAL_REQUESTS,
  INITIAL_TIMESHEET,
  INITIAL_WAYBILLS,
  REQUEST_CATEGORIES,
} from './seed.js';
import { buildGarageExcel, garageExcelFilename } from './garage-excel.js';
import { actorFromStaff, branchScope, type Actor } from './actor.js';
import { GarageDatabase } from './garage-db.js';
import { isGaragePersistEnabled } from './garage-persist.js';
import { demoPasswordHash, hashPassword, verifyPassword } from './password.js';
import { SESSION_MAX_AGE_SEC } from './session-cookie.js';
import {
  GUP_SCOPE_ID,
  STAFF_ROLES,
  isTransportUnitRole,
  type Branch,
  type Driver,
  type Fueling,
  type GarageEvent,
  type GarageSnapshot,
  type Job,
  type Request,
  type StaffUser,
  type TimesheetEntry,
  type Vehicle,
  type Waybill,
} from './garage.types.js';

export type GarageSeedState = {
  fleet?: Vehicle[];
  jobs?: Job[];
  requests?: Request[];
  events?: GarageEvent[];
  drivers?: Driver[];
  waybills?: Waybill[];
  timesheet?: TimesheetEntry[];
  fuelings?: Fueling[];
};

function garageClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    date: `${pick('year')}-${pick('month')}-${pick('day')}`,
    time: `${pick('hour')}:${pick('minute')}`,
  };
}
const SPECIAL_CARRIAGE =
  'передвижение и работа специальных транспортных средств';

function assertPeriod(validFrom: string, validTo: string) {
  if (!isIsoDate(validFrom) || !isIsoDate(validTo)) {
    throw new BadRequestException('Некорректная дата путевого');
  }
  if (validTo < validFrom) {
    throw new BadRequestException(
      'Дата окончания срока не может быть раньше даты начала',
    );
  }
}

function assertOdometer(start: number, end?: number | null) {
  if (end != null && end < start) {
    throw new BadRequestException(
      'Километраж при возврате не может быть меньше показания при выпуске',
    );
  }
}

function acceptablePassword(password: string) {
  return password.length >= 8 && password.trim().length >= 8;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function toHours(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    throw new BadRequestException('Некорректное время');
  }
  return hours + minutes / 60;
}

function initialsFromName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return fullName.trim().slice(0, 2).toUpperCase() || 'НА';
}

function nextVehicleId(fleet: Vehicle[]): string {
  const nums = fleet
    .map((item) => Number.parseInt(item.id, 10))
    .filter((value) => Number.isFinite(value));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return String(next).padStart(2, '0');
}

@Injectable()
export class GarageService implements OnModuleInit, OnModuleDestroy {
  private branches: Branch[] = clone(DEMO_BRANCHES);
  private staff: StaffUser[] = clone(DEMO_STAFF);
  private fleet: Vehicle[] = clone(INITIAL_FLEET);
  private jobs: Job[] = clone(INITIAL_JOBS);
  private requests: Request[] = clone(INITIAL_REQUESTS);
  private events: GarageEvent[] = clone(INITIAL_EVENTS);
  private drivers: Driver[] = clone(INITIAL_DRIVERS);
  private waybills: Waybill[] = clone(INITIAL_WAYBILLS);
  private timesheet: TimesheetEntry[] = clone(INITIAL_TIMESHEET);
  private fuelings: Fueling[] = clone(INITIAL_FUELINGS);
  private db: GarageDatabase | null = null;
  private pendingAudit: { staffId: string; action: string; detail: string } | null = null;
  private readonly memorySessions = new Map<string, { staffId: string; expiresAt: number }>();
  private readonly passwords = new Map<string, string>();
  /** Очередь мутаций: сохранение в Postgres отдаёт цикл событий. */
  private writeTail: Promise<void> = Promise.resolve();

  async onModuleInit() {
    if (!isGaragePersistEnabled()) return;
    if (!process.env.DATABASE_URL?.trim()) {
      throw new Error('Задайте DATABASE_URL — строка подключения PostgreSQL');
    }
    this.db = new GarageDatabase();
    await this.db.open({ importJson: true });
    this.applyState(await this.db.load());
  }

  /** Подмена состояния — только для unit-тестов (без записи в базу) */
  loadSeed(seed: GarageSeedState) {
    void this.db?.close();
    this.db = null;
    if (seed.fleet) this.fleet = clone(seed.fleet);
    if (seed.jobs) this.jobs = clone(seed.jobs);
    if (seed.requests) this.requests = clone(seed.requests);
    if (seed.events) this.events = clone(seed.events);
    if (seed.drivers) this.drivers = clone(seed.drivers);
    if (seed.waybills) this.waybills = clone(seed.waybills);
    if (seed.timesheet) this.timesheet = clone(seed.timesheet);
    if (seed.fuelings) this.fuelings = clone(seed.fuelings);
  }

  async onModuleDestroy() {
    await this.close();
  }

  async close() {
    await this.db?.close();
    this.db = null;
  }

  async openSession(login: string, password: string) {
    const user = this.findStaff(login);
    const hash = user ? await this.passwordForLogin(user.id) : null;
    const matches = verifyPassword(password, hash ?? demoPasswordHash());
    if (!user || !hash || !matches) {
      throw new UnauthorizedException('Неверный логин или пароль');
    }

    const id = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SEC * 1000).toISOString();
    if (this.db) {
      await this.db.createSession(id, user.id, expiresAt);
    } else {
      this.memorySessions.set(id, { staffId: user.id, expiresAt: Date.parse(expiresAt) });
    }
    return id;
  }

  async closeSession(sessionId: string) {
    if (this.db) await this.db.deleteSession(sessionId);
    this.memorySessions.delete(sessionId);
  }

  async createStaff(
    dto: { name: string; role: string; branchId?: string; password: string },
    actor: Actor,
  ): Promise<GarageSnapshot> {
    const release = await this.acquireWrite();
    try {
      return await this.createStaffBody(dto, actor);
    } finally {
      release();
    }
  }

  async changePassword(
    dto: { currentPassword: string; nextPassword: string },
    actor: Actor,
    keepSessionId: string | null,
  ) {
    const release = await this.acquireWrite();
    try {
      await this.changePasswordBody(dto, actor, keepSessionId);
    } finally {
      release();
    }
  }

  async resetStaffPassword(staffId: string, password: string, actor: Actor) {
    const release = await this.acquireWrite();
    try {
      await this.resetStaffPasswordBody(staffId, password, actor);
    } finally {
      release();
    }
  }

  async actorBySession(sessionId: string): Promise<Actor | null> {
    const session = this.db
      ? await this.db.readSession(sessionId)
      : this.memorySession(sessionId);
    if (!session) return null;
    if (Date.parse(session.expiresAt) <= Date.now()) {
      await this.closeSession(sessionId);
      return null;
    }
    const user = this.staff.find((item) => item.id === session.staffId);
    return user ? actorFromStaff(user) : null;
  }

  private findStaff(login: string) {
    const key = login.trim().toLocaleLowerCase('ru-RU');
    return this.staff.find(
      (item) => item.id === login || item.name.trim().toLocaleLowerCase('ru-RU') === key,
    );
  }

  private async createStaffBody(
    dto: { name: string; role: string; branchId?: string; password: string },
    actor: Actor,
  ): Promise<GarageSnapshot> {
    if (actor.role !== 'transport_chief') {
      throw new ForbiddenException('Сотрудников добавляет начальник ТУ');
    }
    const name = dto.name.trim();
    if (name.length < 2) {
      throw new BadRequestException('Укажите фамилию и имя');
    }
    if (!acceptablePassword(dto.password)) {
      throw new BadRequestException('Пароль должен быть не короче 8 символов');
    }
    const role = STAFF_ROLES.find((item) => item === dto.role);
    if (!role) {
      throw new BadRequestException('Неизвестная роль');
    }
    const branchId = isTransportUnitRole(role) ? GUP_SCOPE_ID : dto.branchId?.trim() ?? '';
    if (!isTransportUnitRole(role) && !this.branches.some((item) => item.id === branchId)) {
      throw new BadRequestException('Укажите филиал сотрудника');
    }
    const taken = this.staff.some(
      (item) => item.name.trim().toLocaleLowerCase('ru-RU') === name.toLocaleLowerCase('ru-RU'),
    );
    if (taken) {
      throw new BadRequestException('Сотрудник с таким именем уже есть');
    }
    const id = `u-${randomBytes(4).toString('hex')}`;
    this.staff = [
      ...this.staff,
      { id, name, initials: initialsFromName(name), role, branchId },
    ];
    this.passwords.set(id, hashPassword(dto.password));
    this.record(actor, 'Новый сотрудник', name, 'ready', branchId);
    try {
      return await this.commit(actor);
    } catch (error) {
      this.passwords.delete(id);
      throw error;
    }
  }

  private async changePasswordBody(
    dto: { currentPassword: string; nextPassword: string },
    actor: Actor,
    keepSessionId: string | null,
  ) {
    if (!acceptablePassword(dto.nextPassword)) {
      throw new BadRequestException('Новый пароль должен быть не короче 8 символов');
    }
    if (dto.nextPassword === dto.currentPassword) {
      throw new BadRequestException('Новый пароль совпадает с текущим');
    }
    const currentHash = await this.passwordForLogin(actor.id);
    if (!currentHash || !verifyPassword(dto.currentPassword, currentHash)) {
      throw new UnauthorizedException('Неверный текущий пароль');
    }
    const previous = this.passwords.get(actor.id);
    this.passwords.set(actor.id, hashPassword(dto.nextPassword));
    this.rememberAudit(actor, 'Сменён пароль', actor.name);
    try {
      await this.commit(actor);
    } catch (error) {
      if (previous) this.passwords.set(actor.id, previous);
      else this.passwords.delete(actor.id);
      throw error;
    }
    await this.dropOtherSessions(actor.id, keepSessionId);
  }

  private async resetStaffPasswordBody(staffId: string, password: string, actor: Actor) {
    if (actor.role !== 'transport_chief') {
      throw new ForbiddenException('Пароль сотрудника меняет начальник ТУ');
    }
    if (staffId === actor.id) {
      throw new BadRequestException('Свой пароль меняйте в шапке');
    }
    const user = this.staff.find((item) => item.id === staffId);
    if (!user) {
      throw new NotFoundException('Сотрудник не найден');
    }
    if (!acceptablePassword(password)) {
      throw new BadRequestException('Пароль должен быть не короче 8 символов');
    }
    const previous = this.passwords.get(user.id);
    this.passwords.set(user.id, hashPassword(password));
    this.rememberAudit(actor, 'Сброшен пароль', user.name);
    try {
      await this.commit(actor);
    } catch (error) {
      if (previous) this.passwords.set(user.id, previous);
      else this.passwords.delete(user.id);
      throw error;
    }
    await this.dropOtherSessions(user.id, null);
  }

  private async dropOtherSessions(staffId: string, keepSessionId: string | null) {
    for (const [id, row] of this.memorySessions) {
      if (row.staffId === staffId && id !== keepSessionId) this.memorySessions.delete(id);
    }
    if (this.db) await this.db.deleteStaffSessions(staffId, keepSessionId);
  }

  private async passwordForLogin(staffId: string) {
    const known = this.passwords.get(staffId);
    if (known) return known;
    if (this.db) return this.db.passwordHash(staffId);
    return demoPasswordHash();
  }

  private memorySession(sessionId: string) {
    const row = this.memorySessions.get(sessionId);
    if (!row) return null;
    return { staffId: row.staffId, expiresAt: new Date(row.expiresAt).toISOString() };
  }

  getSnapshot(actor?: Actor): GarageSnapshot {
    const clock = garageClock();
    const snapshot: GarageSnapshot = {
      demo: false,
      date: clock.date,
      snapshotTime: clock.time,
      branches: clone(this.branches),
      branch: clone(this.branches[0] ?? DEMO_BRANCH),
      staff: clone(this.staff),
      drivers: clone(this.drivers),
      fleet: clone(this.fleet),
      jobs: clone(this.jobs),
      requests: clone(this.requests),
      waybills: clone(this.waybills),
      timesheet: clone(this.timesheet),
      fuelings: clone(this.fuelings),
      events: clone(this.events),
      dispatchers: clone(DISPATCHERS),
    };
    const scope = actor ? branchScope(actor) : null;
    return scope ? scopeSnapshot(snapshot, scope) : snapshot;
  }

  async createRequest(dto: CreateRequestDto, actor: Actor): Promise<GarageSnapshot> {
    const release = await this.acquireWrite();
    try {
    return await this.createRequestBody(dto, actor);
    } finally {
      release();
    }
  }

  private async createRequestBody(dto: CreateRequestDto, actor: Actor): Promise<GarageSnapshot> {
    const title = dto.title.trim();
    const location = dto.location.trim();
    if (!title || !location) {
      throw new BadRequestException('Укажите работы и адрес объекта');
    }

    const creator = this.staff.find((user) => user.id === actor.id);
    if (!creator) {
      throw new BadRequestException('Неизвестный заявитель');
    }

    const isTuCreator = isTransportUnitRole(creator.role);
    let branchId = creator.branchId;
    if (isTuCreator) {
      if (!dto.branchId || !this.branches.some((item) => item.id === dto.branchId)) {
        throw new BadRequestException('Укажите филиал для заявки');
      }
      branchId = dto.branchId;
    } else if (!this.branches.some((item) => item.id === creator.branchId)) {
      throw new BadRequestException('Заявку может создать только сотрудник филиала');
    }

    if (!REQUEST_CATEGORIES.some((item) => item === dto.category)) {
      throw new BadRequestException('Неизвестный тип техники');
    }

    let preferredVehicleId: string | undefined;
    let preferredPlate: string | undefined;
    if (dto.preferredVehicleId) {
      const preferred = this.fleet.find((item) => item.id === dto.preferredVehicleId);
      if (
        !preferred ||
        preferred.branchId !== branchId ||
        preferred.category !== dto.category ||
        preferred.status !== 'ready'
      ) {
        throw new BadRequestException(
          'Выберите свободную машину нужного типа в филиале заявки',
        );
      }
      preferredVehicleId = preferred.id;
      preferredPlate = preferred.plate;
    }

    const start = toHours(dto.start);
    const end = toHours(dto.end);
    if (end <= start) {
      throw new BadRequestException('Окончание должно быть позже начала.');
    }

    const id = Math.max(...this.requests.map((request) => request.id), 1050) + 1;
    this.requests = [
      {
        id,
        title,
        location,
        category: dto.category,
        start,
        end,
        urgent: dto.urgent,
        branchId,
        creatorId: creator.id,
        preferredVehicleId,
        preferredPlate,
      },
      ...this.requests,
    ];
    this.record(
      actor,
      `Новая заявка № ${id}`,
      preferredPlate
        ? `${location} · ${dto.category} · ${preferredPlate}`
        : `${location} · ${dto.category}`,
      'request',
      branchId,
    );
    return await this.commit(actor);
  }

  async assignRequest(requestId: number, vehicleId: string, actor: Actor): Promise<GarageSnapshot> {
    const release = await this.acquireWrite();
    try {
    return await this.assignRequestBody(requestId, vehicleId, actor);
    } finally {
      release();
    }
  }

  private async assignRequestBody(
    requestId: number,
    vehicleId: string,
    actor: Actor,
  ): Promise<GarageSnapshot> {
    const request = this.requests.find((item) => item.id === requestId);
    if (!request) {
      throw new NotFoundException('Заявка не найдена');
    }
    if (request.assigned) {
      throw new BadRequestException('Эта заявка уже распределена');
    }

    const vehicle = this.fleet.find((item) => item.id === vehicleId);
    this.assertScope(actor, request.branchId);
    if (
      !vehicle ||
      vehicle.status !== 'ready' ||
      vehicle.category !== request.category ||
      vehicle.branchId !== request.branchId
    ) {
      throw new BadRequestException(
        'Выберите свободную технику подходящего типа в том же филиале',
      );
    }

    this.fleet = this.fleet.map((item) =>
      item.id === vehicle.id ? { ...item, status: 'reserved' } : item,
    );
    this.jobs = [
      ...this.jobs,
      {
        id: request.id,
        vehicle: vehicle.id,
        title: request.title,
        location: request.location,
        start: request.start,
        end: request.end,
        tone: 'reserved',
      },
    ];
    this.requests = this.requests.map((item) =>
      item.id === request.id ? { ...item, assigned: vehicle.id } : item,
    );
    this.record(
      actor,
      `Заявка № ${request.id} распределена`,
      `${vehicle.name} · ${vehicle.driver}`,
      'ready',
      request.branchId,
    );
    return await this.commit(actor);
  }

  async assignDriver(vehicleId: string, dto: AssignDriverDto, actor: Actor): Promise<GarageSnapshot> {
    const release = await this.acquireWrite();
    try {
    return await this.assignDriverBody(vehicleId, dto, actor);
    } finally {
      release();
    }
  }

  private async assignDriverBody(
    vehicleId: string,
    dto: AssignDriverDto,
    actor: Actor,
  ): Promise<GarageSnapshot> {
    const vehicle = this.fleet.find((item) => item.id === vehicleId);
    if (!vehicle) {
      throw new NotFoundException('Техника не найдена');
    }
    this.assertScope(actor, vehicle.branchId);

    const driver = this.drivers.find((item) => item.id === dto.driverId);
    if (!driver) {
      throw new BadRequestException('Водитель не найден');
    }
    this.assertDriverInBranch(driver.id, vehicle.branchId, actor);

    this.fleet = this.fleet.map((item) =>
      item.id === vehicleId
        ? {
            ...item,
            driverId: driver.id,
            driver: driver.fullName,
            initials: driver.initials,
          }
        : item,
    );
    this.record(
      actor,
      `${vehicle.name}: сменён водитель`,
      `${driver.fullName} · кат. ${driver.licenseCategory}`,
      'ready',
      vehicle.branchId,
    );
    return await this.commit(actor);
  }

  async startService(vehicleId: string, actor: Actor): Promise<GarageSnapshot> {
    const release = await this.acquireWrite();
    try {
      return await this.startServiceBody(vehicleId, actor);
    } finally {
      release();
    }
  }

  private async startServiceBody(vehicleId: string, actor: Actor): Promise<GarageSnapshot> {
    const vehicle = this.fleet.find((item) => item.id === vehicleId);
    if (!vehicle) {
      throw new NotFoundException('Техника не найдена');
    }
    this.assertFleetEditor(actor);
    this.assertScope(actor, vehicle.branchId);
    if (vehicle.status === 'service') {
      throw new BadRequestException('Эта техника уже на обслуживании');
    }
    if (vehicle.status !== 'ready' || this.requests.some((item) => item.assigned === vehicle.id)) {
      throw new BadRequestException('Сначала снимите технику с заявок');
    }

    this.fleet = this.fleet.map((item) =>
      item.id === vehicle.id ? { ...item, status: 'service' } : item,
    );
    this.jobs = this.jobs.filter((item) => item.vehicle !== vehicle.id);
    this.record(
      actor,
      `${vehicle.name}: на обслуживании`,
      'Выезды закрыты до возврата в парк',
      'ready',
      vehicle.branchId,
    );
    return await this.commit(actor);
  }

  async finishService(vehicleId: string, actor: Actor): Promise<GarageSnapshot> {
    const release = await this.acquireWrite();
    try {
    return await this.finishServiceBody(vehicleId, actor);
    } finally {
      release();
    }
  }

  private async finishServiceBody(vehicleId: string, actor: Actor): Promise<GarageSnapshot> {
    const vehicle = this.fleet.find((item) => item.id === vehicleId);
    if (!vehicle) {
      throw new NotFoundException('Техника не найдена');
    }
    this.assertFleetEditor(actor);
    this.assertScope(actor, vehicle.branchId);
    if (vehicle.status !== 'service') {
      throw new BadRequestException('Эта техника не находится на обслуживании');
    }

    this.fleet = this.fleet.map((item) =>
      item.id === vehicle.id ? { ...item, status: 'ready' } : item,
    );
    this.record(
      actor,
      `${vehicle.name} возвращена в парк`,
      'Обслуживание завершено · техника готова к выезду',
      'ready',
      vehicle.branchId,
    );
    return await this.commit(actor);
  }

  async createVehicle(dto: CreateVehicleDto, actor: Actor): Promise<GarageSnapshot> {
    const release = await this.acquireWrite();
    try {
    return await this.createVehicleBody(dto, actor);
    } finally {
      release();
    }
  }

  private async createVehicleBody(dto: CreateVehicleDto, actor: Actor): Promise<GarageSnapshot> {
    const name = dto.name.trim();
    const plate = dto.plate.trim().replace(/\s+/g, ' ').toUpperCase();
    const capacity = dto.capacity?.trim() || '—';

    if (!this.branches.some((item) => item.id === dto.branchId)) {
      throw new BadRequestException('Неизвестный филиал');
    }
    this.assertScope(actor, dto.branchId);
    if (this.fleet.some((item) => item.plate.toUpperCase() === plate)) {
      throw new BadRequestException('Техника с таким госномером уже есть в парке');
    }

    if (!isIsoDate(dto.inspectionExpiresAt)) {
      throw new BadRequestException('Некорректная дата техосмотра');
    }
    if (
      (dto.licenseExpiresAt && !isIsoDate(dto.licenseExpiresAt)) ||
      (dto.medicalExamExpiresAt && !isIsoDate(dto.medicalExamExpiresAt))
    ) {
      throw new BadRequestException('Некорректная дата прав или медосмотра');
    }
    const driver = this.resolveDriverForNewVehicle(dto);
    this.assertDriverInBranch(driver.id, dto.branchId, actor);
    const vehicle: Vehicle = {
      id: nextVehicleId(this.fleet),
      name,
      category: dto.category,
      plate,
      driver: driver.fullName,
      initials: driver.initials,
      driverId: driver.id,
      branchId: dto.branchId,
      status: 'ready',
      fuel: dto.fuel ?? 100,
      hours: dto.hours ?? 0,
      capacity,
      inspectionExpiresAt: dto.inspectionExpiresAt,
    };

    this.fleet = [vehicle, ...this.fleet];
    this.record(
      actor,
      `В парк добавлена ${vehicle.name}`,
      `${vehicle.plate} · ${vehicle.category} · ${vehicle.driver}`,
      'ready',
      dto.branchId,
    );
    return await this.commit(actor);
  }

  async updateVehicle(
    vehicleId: string,
    dto: UpdateVehicleDto,
    actor: Actor,
  ): Promise<GarageSnapshot> {
    const release = await this.acquireWrite();
    try {
      return await this.updateVehicleBody(vehicleId, dto, actor);
    } finally {
      release();
    }
  }

  private async updateVehicleBody(
    vehicleId: string,
    dto: UpdateVehicleDto,
    actor: Actor,
  ): Promise<GarageSnapshot> {
    const vehicle = this.fleet.find((item) => item.id === vehicleId);
    if (!vehicle) {
      throw new NotFoundException('Техника не найдена');
    }
    this.assertFleetEditor(actor);
    this.assertScope(actor, vehicle.branchId);

    const plate = dto.plate.trim().replace(/\s+/g, ' ').toUpperCase();
    if (plate.length < 3) {
      throw new BadRequestException('Укажите госномер');
    }
    const plateTaken = this.fleet.some((item) => {
      if (item.id === vehicle.id) return false;
      return item.plate.trim().replace(/\s+/g, ' ').toUpperCase() === plate;
    });
    if (plateTaken) {
      throw new BadRequestException('Техника с таким госномером уже есть в парке');
    }
    if (!isIsoDate(dto.inspectionExpiresAt)) {
      throw new BadRequestException('Некорректная дата техосмотра');
    }
    if (!isIsoDate(dto.licenseExpiresAt) || !isIsoDate(dto.medicalExamExpiresAt)) {
      throw new BadRequestException('Некорректная дата прав или медосмотра');
    }
    const snils = normalizeSnils(dto.snils);
    if (!snils) {
      throw new BadRequestException('СНИЛС должен содержать 11 цифр');
    }

    const driver = this.drivers.find((item) => item.id === vehicle.driverId);
    if (!driver) {
      throw new BadRequestException('У техники нет водителя');
    }

    if (!this.branches.some((item) => item.id === dto.branchId)) {
      throw new BadRequestException('Неизвестный филиал');
    }
    if (dto.branchId !== vehicle.branchId) {
      this.assertScope(actor, dto.branchId);
      if (vehicle.status !== 'ready' || this.requests.some((item) => item.assigned === vehicle.id)) {
        throw new BadRequestException('Сначала снимите технику с заявок');
      }
    }

    this.fleet = this.fleet.map((item) =>
      item.id === vehicle.id
        ? {
            ...item,
            plate,
            branchId: dto.branchId,
            inspectionExpiresAt: dto.inspectionExpiresAt,
          }
        : item,
    );
    this.drivers = this.drivers.map((item) =>
      item.id === driver.id
        ? {
            ...item,
            licenseExpiresAt: dto.licenseExpiresAt,
            medicalExamExpiresAt: dto.medicalExamExpiresAt,
            snils,
          }
        : item,
    );
    this.record(
      actor,
      `${vehicle.name}: обновлена карточка`,
      `${plate} · ${driver.fullName}`,
      'ready',
      dto.branchId,
    );
    return await this.commit(actor);
  }

  async createWaybill(dto: CreateWaybillDto, actor: Actor): Promise<GarageSnapshot> {
    const release = await this.acquireWrite();
    try {
    return await this.createWaybillBody(dto, actor);
    } finally {
      release();
    }
  }

  private async createWaybillBody(dto: CreateWaybillDto, actor: Actor): Promise<GarageSnapshot> {
    assertPeriod(dto.validFrom, dto.validTo);
    assertOdometer(dto.odometerStart, dto.odometerEnd);

    const request = this.requests.find((item) => item.id === dto.requestId);
    if (!request) {
      throw new NotFoundException('Заявка не найдена');
    }
    this.assertScope(actor, request.branchId);
    if (!request.assigned) {
      throw new BadRequestException('Сначала назначьте технику на заявку');
    }
    if (this.waybills.some((item) => item.requestId === request.id)) {
      throw new BadRequestException('По этой заявке путевой уже выдан');
    }

    const vehicle = this.fleet.find((item) => item.id === request.assigned);
    if (!vehicle) {
      throw new BadRequestException('Назначенная техника не найдена');
    }
    if (vehicle.branchId !== request.branchId) {
      throw new BadRequestException('Техника заявки из другого филиала');
    }

    const driver = this.drivers.find((item) => item.id === vehicle.driverId);
    if (!driver) {
      throw new BadRequestException('У машины не закреплён водитель');
    }
    const blocked = waybillDocumentProblem(driver, vehicle, dto.validTo);
    if (blocked) {
      throw new BadRequestException(blocked);
    }

    const branch =
      this.branches.find((item) => item.id === vehicle.branchId) ??
      this.branches[0] ??
      DEMO_BRANCH;
    const number = this.nextWaybillNumber(vehicle.branchId);
    const id = `w-${Date.now().toString(36)}`;
    const departureAt = `${dto.validFrom}T08:00:00`;
    const waybill: Waybill = {
      id,
      number,
      requestId: request.id,
      requestTitle: request.title,
      vehicleId: vehicle.id,
      driverId: driver.id,
      branchId: vehicle.branchId,
      validFrom: dto.validFrom,
      validTo: dto.validTo,
      issuerName: branch.legalName,
      issuerAddress: branch.address,
      issuerPhone: branch.phone,
      issuerOgrn: branch.ogrn,
      vehicleType: vehicle.category,
      vehicleBrandModel: vehicle.name,
      vehiclePlate: vehicle.plate,
      techControlAt: `${dto.validFrom}T07:40:00`,
      techControlResult: 'Исправен, выпуск разрешён',
      techControllerName: 'В. Громов',
      departureAt,
      returnAt: undefined,
      odometerStart: dto.odometerStart,
      odometerEnd: dto.odometerEnd ?? undefined,
      driverName: driver.fullName,
      licenseSeries: driver.licenseSeries,
      licenseNumber: driver.licenseNumber,
      licenseIssuedAt: driver.licenseIssuedAt,
      licenseCategory: driver.licenseCategory,
      snils: driver.snils,
      medicalExamAt: `${dto.validFrom}T07:25:00`,
      medicalExamResult: 'Допущен к управлению ТС',
      medicName: 'С. Иванова',
      carriageKind: SPECIAL_CARRIAGE,
      messageKind: dto.messageKind ?? 'городское',
    };

    this.waybills = [waybill, ...this.waybills];
    this.record(
      actor,
      `Выдан путевой № ${number}`,
      `${request.title} · ${vehicle.name} · ${dto.validFrom}–${dto.validTo}`,
      'ready',
      vehicle.branchId,
    );
    return await this.commit(actor);
  }

  async updateWaybill(waybillId: string, dto: UpdateWaybillDto, actor: Actor): Promise<GarageSnapshot> {
    const release = await this.acquireWrite();
    try {
    return await this.updateWaybillBody(waybillId, dto, actor);
    } finally {
      release();
    }
  }

  private async updateWaybillBody(
    waybillId: string,
    dto: UpdateWaybillDto,
    actor: Actor,
  ): Promise<GarageSnapshot> {
    const current = this.waybills.find((item) => item.id === waybillId);
    if (!current) {
      throw new NotFoundException('Путевой лист не найден');
    }
    this.assertScope(actor, current.branchId);

    const validFrom = dto.validFrom ?? current.validFrom;
    const validTo = dto.validTo ?? current.validTo;
    assertPeriod(validFrom, validTo);

    const odometerStart = dto.odometerStart ?? current.odometerStart;
    const odometerEnd =
      dto.odometerEnd === null
        ? undefined
        : (dto.odometerEnd ?? current.odometerEnd);
    assertOdometer(odometerStart, odometerEnd);

    const vehicle = this.fleet.find((item) => item.id === current.vehicleId);
    const driver = this.drivers.find((item) => item.id === current.driverId);
    if (!vehicle || !driver) {
      throw new BadRequestException('У путевого нет машины или водителя');
    }
    const blocked = waybillDocumentProblem(driver, vehicle, validTo, 'сохранить');
    if (blocked) {
      throw new BadRequestException(blocked);
    }

    this.waybills = this.waybills.map((item) =>
      item.id === waybillId
        ? {
            ...item,
            validFrom,
            validTo,
            odometerStart,
            odometerEnd,
            messageKind: dto.messageKind ?? item.messageKind,
            departureAt: dto.validFrom
              ? `${validFrom}T08:00:00`
              : item.departureAt,
          }
        : item,
    );
    this.record(
      actor,
      `Обновлён путевой ${current.vehicleBrandModel}`,
      `${validFrom}–${validTo} · километраж ${odometerStart} км`,
      'ready',
      current.branchId,
    );
    return await this.commit(actor);
  }

  async exportExcel(actor?: Actor) {
    const snapshot = this.getSnapshot(actor);
    return {
      filename: garageExcelFilename(snapshot),
      buffer: await buildGarageExcel(snapshot),
    };
  }

  private applyState(state: {
    branches: Branch[];
    staff: StaffUser[];
    fleet: Vehicle[];
    jobs: Job[];
    requests: Request[];
    events: GarageEvent[];
    drivers: Driver[];
    waybills: Waybill[];
    timesheet: TimesheetEntry[];
    fuelings: Fueling[];
  }) {
    this.branches = clone(state.branches);
    this.staff = clone(state.staff);
    this.fleet = clone(state.fleet);
    this.jobs = clone(state.jobs);
    this.requests = clone(state.requests);
    this.events = clone(state.events);
    this.drivers = clone(state.drivers);
    this.waybills = clone(state.waybills);
    this.timesheet = clone(state.timesheet);
    this.fuelings = clone(state.fuelings);
  }

  private async acquireWrite(): Promise<() => void> {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = () => resolve();
    });
    const previous = this.writeTail;
    this.writeTail = gate;
    await previous;
    return release;
  }

  private async commit(actor?: Actor): Promise<GarageSnapshot> {
    if (this.db) {
      try {
        await this.db.save(
          {
            branches: this.branches,
            staff: this.staff,
            fleet: this.fleet,
            jobs: this.jobs,
            requests: this.requests,
            events: this.events,
            drivers: this.drivers,
            waybills: this.waybills,
            timesheet: this.timesheet,
            fuelings: this.fuelings,
          },
          this.passwords,
        );
      } catch (error) {
        try {
          this.applyState(await this.db.load());
        } catch {
          // В ответе остаётся ошибка записи, а не ошибка повторного чтения.
        }
        throw error;
      }
      if (this.pendingAudit) {
        await this.db.insertAudit(
          this.pendingAudit.staffId,
          this.pendingAudit.action,
          this.pendingAudit.detail,
          new Date().toISOString(),
        );
      }
    }
    this.pendingAudit = null;
    return this.getSnapshot(actor);
  }

  private rememberAudit(actor: Actor, title: string, detail: string) {
    this.pendingAudit = { staffId: actor.id, action: title, detail };
  }

  private record(
    actor: Actor,
    title: string,
    detail: string,
    type: GarageEvent['type'],
    branchId: string,
  ) {
    this.addEvent(title, `${detail} · ${actor.name}`, type, branchId);
    this.pendingAudit = { staffId: actor.id, action: title, detail };
  }

  private nextWaybillNumber(branchId: string) {
    const used = this.waybills
      .filter((item) => item.branchId === branchId)
      .map((item) => item.number)
      .filter((value) => Number.isInteger(value) && value > 0);
    return (used.length ? Math.max(...used) : 0) + 1;
  }

  private assertDriverInBranch(driverId: string, branchId: string, actor: Actor) {
    if (driverId === 'd-unassigned' || isTransportUnitRole(actor.role)) return;
    const homes = new Set(
      this.fleet
        .filter((item) => item.driverId === driverId)
        .map((item) => item.branchId),
    );
    if (homes.size > 0 && !homes.has(branchId)) {
      throw new BadRequestException('Водитель закреплён за другим филиалом');
    }
  }

  private assertFleetEditor(actor: Actor) {
    if (actor.role === 'dispatcher' || isTransportUnitRole(actor.role)) return;
    throw new ForbiddenException('Технику правит диспетчер');
  }

  private assertScope(actor: Actor, branchId: string) {
    const scope = branchScope(actor);
    if (scope && scope !== branchId) {
      throw new ForbiddenException('Нет доступа к этому филиалу');
    }
  }

  private resolveDriverForNewVehicle(dto: CreateVehicleDto) {
    if (dto.driverId) {
      const existing = this.drivers.find((item) => item.id === dto.driverId);
      if (!existing) {
        throw new BadRequestException('Водитель не найден');
      }
      return existing;
    }

    const fullName = dto.driverName?.trim() || 'Не назначен';
    if (!dto.driverName?.trim()) {
      const unassigned = this.drivers.find((item) => item.id === 'd-unassigned');
      if (unassigned) return unassigned;
      const created: Driver = {
        id: 'd-unassigned',
        fullName: 'Не назначен',
        initials: 'НА',
        licenseCategory: '—',
        licenseSeries: '—',
        licenseNumber: '—',
        licenseIssuedAt: '2000-01-01',
        licenseExpiresAt: '2000-01-01',
        medicalExamExpiresAt: '2000-01-01',
        snils: '000-000-000 00',
      };
      this.drivers = [...this.drivers, created];
      return created;
    }

    if (!dto.licenseExpiresAt || !dto.medicalExamExpiresAt) {
      throw new BadRequestException('Укажите срок прав и медосмотра нового водителя');
    }

    const created: Driver = {
      id: `d-${Date.now().toString(36)}`,
      fullName,
      initials: initialsFromName(fullName),
      licenseCategory: 'C',
      licenseSeries: '—',
      licenseNumber: '—',
      licenseIssuedAt: '2000-01-01',
      licenseExpiresAt: dto.licenseExpiresAt,
      medicalExamExpiresAt: dto.medicalExamExpiresAt,
      snils: '000-000-000 00',
    };
    this.drivers = [...this.drivers, created];
    return created;
  }

  private addEvent(
    title: string,
    detail: string,
    type: GarageEvent['type'],
    branchId: string,
  ) {
    this.events = [{ time: garageClock().time, title, detail, type, branchId }, ...this.events];
  }
}

function scopeSnapshot(snapshot: GarageSnapshot, branchId: string): GarageSnapshot {
  const branch = snapshot.branches.find((item) => item.id === branchId) ?? snapshot.branch;
  const fleet = snapshot.fleet.filter((item) => item.branchId === branchId);
  const fleetIds = new Set(fleet.map((item) => item.id));
  const driverIds = new Set(fleet.map((item) => item.driverId));
  return {
    ...snapshot,
    branch,
    fleet,
    drivers: snapshot.drivers.filter((item) => driverIds.has(item.id)),
    requests: snapshot.requests.filter((item) => item.branchId === branchId),
    waybills: snapshot.waybills.filter((item) => item.branchId === branchId),
    jobs: snapshot.jobs.filter((item) => fleetIds.has(item.vehicle)),
    fuelings: snapshot.fuelings.filter((item) => fleetIds.has(item.vehicleId)),
    timesheet: snapshot.timesheet.filter((item) => driverIds.has(item.driverId)),
    staff: snapshot.staff.filter((item) => item.branchId === branchId),
    branches: [branch],
    events: snapshot.events.filter((item) => item.branchId === branchId),
  };
}
