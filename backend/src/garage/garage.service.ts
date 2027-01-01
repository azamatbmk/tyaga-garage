import { randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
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
  REQUEST_CATEGORIES,
} from './seed.js';
import { buildGarageExcel, garageExcelFilename } from './garage-excel.js';
import { actorFromStaff, branchScope, workspaceForRole, type Actor } from './actor.js';
import { inspectionMime } from './inspection.js';
import type { TimesheetDto } from './dto/operations.dto.js';
import { GarageDatabase, type GarageDbState, type InspectionFile } from './garage-db.js';
import { isGaragePersistEnabled } from './garage-persist.js';
import { DEMO_PASSWORD, demoPasswordHash, hashPassword, verifyPassword } from './password.js';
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
const SPECIAL_CARRIAGE = 'передвижение и работа специальных транспортных средств';

function assertPeriod(validFrom: string, validTo: string) {
  if (!isIsoDate(validFrom) || !isIsoDate(validTo)) {
    throw new BadRequestException('Некорректная дата путевого');
  }
  if (validTo < validFrom) {
    throw new BadRequestException('Дата окончания срока не может быть раньше даты начала');
  }
}

function checkMileage(vehicle: Vehicle, expected?: number | null) {
  if (expected !== undefined && expected !== (vehicle.mileage ?? null)) {
    throw new ConflictException('Пробег уже изменился. Обновите страницу перед сохранением');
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
  return (
    password.trim().length >= 8 &&
    password.length <= 256 &&
    (process.env.NODE_ENV !== 'production' || password !== DEMO_PASSWORD)
  );
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function toHours(value: string): number {
  const [hours = NaN, minutes = NaN] = value.split(':').map(Number);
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
  if (parts[0] && parts[1]) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return fullName.trim().slice(0, 2).toUpperCase() || 'НА';
}

function plateKey(plate: string) {
  return plate.replace(/[\s·.-]/g, '').toUpperCase();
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
  private readonly inspectionFiles = new Map<string, InspectionFile>();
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
  private beforeWrite: GarageDbState | null = null;
  private pendingAudit: { staffId: string; action: string; detail: string } | null = null;
  private readonly memorySessions = new Map<string, { staffId: string; expiresAt: number }>();
  private readonly loginFailures = new Map<string, { until: number; count: number }>();
  private readonly passwords = new Map<string, string>();
  /** Очередь мутаций: сохранение в Postgres отдаёт цикл событий. */
  private writeTail: Promise<void> = Promise.resolve();

  async onModuleInit() {
    if (!isGaragePersistEnabled()) return;
    if (!process.env.DATABASE_URL?.trim()) {
      throw new Error('Задайте DATABASE_URL — строка подключения PostgreSQL');
    }
    this.db = new GarageDatabase();
    try {
      await this.db.open({ importJson: true });
      this.applyState(await this.db.load());
    } catch (error) {
      await this.close();
      throw error;
    }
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
    await this.writeTail;
    await this.db?.close();
    this.db = null;
  }

  async openSession(login: string, password: string) {
    return this.write(() => this.openSessionBody(login, password));
  }

  private async openSessionBody(login: string, password: string) {
    const user = this.findStaff(login);
    const key = user?.id ?? login.trim().toLocaleLowerCase('ru-RU');
    const now = Date.now();
    const previous = this.loginFailures.get(key);
    const attempts =
      previous && previous.until > now ? previous : { count: 0, until: now + 60_000 };
    if (attempts.count >= 8) {
      throw new HttpException(
        'Слишком много попыток. Повторите через минуту',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const hash = user ? await this.passwordForLogin(user.id) : null;
    const matches = verifyPassword(password, hash ?? demoPasswordHash());
    const demoLogin = process.env.NODE_ENV === 'production' && password === DEMO_PASSWORD;
    if (!user || !hash || !matches || demoLogin) {
      if (this.loginFailures.size >= 4096) {
        for (const [id, entry] of this.loginFailures) {
          if (entry.until <= now) this.loginFailures.delete(id);
        }
      }
      if (this.loginFailures.size < 4096 || previous) {
        this.loginFailures.set(key, { count: attempts.count + 1, until: attempts.until });
      }
      throw new UnauthorizedException('Неверный логин или пароль');
    }

    this.loginFailures.delete(key);
    const id = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SEC * 1000).toISOString();
    if (this.db) {
      await this.db.createSession(id, user.id, expiresAt, hash);
    } else {
      for (const [key, session] of this.memorySessions) {
        if (session.expiresAt <= Date.now()) this.memorySessions.delete(key);
      }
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
    return this.write(() => this.createStaffBody(dto, actor));
  }

  async changePassword(
    dto: { currentPassword: string; nextPassword: string },
    actor: Actor,
    keepSessionId: string | null,
  ) {
    return this.write(() => this.changePasswordBody(dto, actor, keepSessionId));
  }

  async resetStaffPassword(staffId: string, password: string, actor: Actor) {
    return this.write(() => this.resetStaffPasswordBody(staffId, password, actor));
  }

  async actorBySession(sessionId: string): Promise<Actor | null> {
    const session = this.db ? await this.db.readSession(sessionId) : this.memorySession(sessionId);
    if (!session) return null;
    if (!(Date.parse(session.expiresAt) > Date.now())) {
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
    const branchId = isTransportUnitRole(role) ? GUP_SCOPE_ID : (dto.branchId?.trim() ?? '');
    if (!isTransportUnitRole(role) && !this.branches.some((item) => item.id === branchId)) {
      throw new BadRequestException('Укажите филиал сотрудника');
    }
    const taken = this.findStaff(name);
    if (taken) {
      throw new BadRequestException('Сотрудник с таким именем уже есть');
    }
    const id = `u-${randomUUID()}`;
    this.staff = [...this.staff, { id, name, initials: initialsFromName(name), role, branchId }];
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
      throw new BadRequestException('Неверный текущий пароль');
    }
    const previous = this.passwords.get(actor.id);
    this.passwords.set(actor.id, hashPassword(dto.nextPassword));
    this.rememberAudit(actor, 'Сменён пароль', actor.name);
    try {
      await this.commit(actor, { staffId: actor.id, keepSessionId });
    } catch (error) {
      if (previous) this.passwords.set(actor.id, previous);
      else this.passwords.delete(actor.id);
      throw error;
    }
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
      await this.commit(actor, { staffId: user.id, keepSessionId: null });
    } catch (error) {
      if (previous) this.passwords.set(user.id, previous);
      else this.passwords.delete(user.id);
      throw error;
    }
  }

  private dropOtherSessions(staffId: string, keepSessionId: string | null) {
    for (const [id, row] of this.memorySessions) {
      if (row.staffId === staffId && id !== keepSessionId) this.memorySessions.delete(id);
    }
  }

  private async passwordForLogin(staffId: string) {
    const known = this.passwords.get(staffId);
    if (known) return known;
    if (this.db) return this.db.passwordHash(staffId);
    return process.env.NODE_ENV === 'production' ? null : demoPasswordHash();
  }

  private memorySession(sessionId: string) {
    const row = this.memorySessions.get(sessionId);
    if (!row) return null;
    return { staffId: row.staffId, expiresAt: new Date(row.expiresAt).toISOString() };
  }

  getSnapshot(actor: Actor): GarageSnapshot {
    const scope = branchScope(actor);
    const clock = garageClock();
    const state = this.beforeWrite ?? this.currentState();
    const firstBranch = state.branches[0];
    if (!firstBranch) throw new Error('В гараже нет филиалов');
    const snapshot: GarageSnapshot = {
      demo: false,
      date: clock.date,
      snapshotTime: clock.time,
      ...clone({
        ...state,
        fuelings:
          actor.role === 'transport_chief' || actor.role === 'senior_dispatcher'
            ? state.fuelings
            : [],
      }),
      branch: clone(firstBranch),
      dispatchers: state.staff
        .filter(
          (user) =>
            (user.role === 'dispatcher' || user.role === 'senior_dispatcher') &&
            (scope === null || user.branchId === scope),
        )
        .map((user) => ({
          name: user.name,
          initials: user.initials,
          role: user.role === 'dispatcher' ? 'Диспетчер филиала' : 'Старший диспетчер',
          color: user.role === 'dispatcher' ? 'mint' : 'violet',
        })),
    };
    if (scope === null) return snapshot;
    const scoped = scopeSnapshot(snapshot, scope);
    const workspace = workspaceForRole(actor.role);
    if (workspace === 'dispatcher') return scoped;

    const applicant = workspace === 'applicant';
    const requests = applicant
      ? scoped.requests.filter((item) => item.creatorId === actor.id)
      : scoped.requests;
    const authors = new Set(requests.map((item) => item.creatorId));
    return {
      ...scoped,
      requests,
      staff: applicant ? [] : scoped.staff.filter((item) => authors.has(item.id)),
      // Механику для техосмотра нужен весь парк подразделения, остальным заявителям — свободные машины.
      fleet: applicant
        ? scoped.fleet
            .filter((item) => actor.role === 'mechanic' || item.status === 'ready')
            .map((item) => ({
              id: item.id,
              name: item.name,
              plate: item.plate,
              category: item.category,
              branchId: item.branchId,
              status: item.status,
              capacity: item.capacity,
              inspectionId: actor.role === 'mechanic' ? item.inspectionId : undefined,
              driver: '',
              driverId: '',
              initials: '',
              inspectionExpiresAt: actor.role === 'mechanic' ? item.inspectionExpiresAt : '',
              hours: 0,
              fuel: 0,
            }))
        : [],
      drivers: [],
      jobs: [],
      waybills: [],
      timesheet: [],
      fuelings: [],
      events: [],
      dispatchers: [],
    };
  }

  async createRequest(dto: CreateRequestDto, actor: Actor): Promise<GarageSnapshot> {
    return this.write(() => this.createRequestBody(dto, actor));
  }

  private async createRequestBody(dto: CreateRequestDto, actor: Actor): Promise<GarageSnapshot> {
    const title = dto.title.trim();
    const location = dto.location.trim();
    if (!title || !location) {
      throw new BadRequestException('Укажите работы и адрес объекта');
    }

    if (actor.role === 'branch_chief') {
      throw new ForbiddenException('Начальнику филиала доступен только просмотр заявок');
    }
    const creator = this.staff.find((user) => user.id === actor.id);
    if (!creator) {
      throw new BadRequestException('Неизвестный заявитель');
    }

    const isTuCreator = isTransportUnitRole(creator.role);
    let branchId = creator.branchId;
    if (dto.branchId) this.assertScope(actor, dto.branchId);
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
        throw new BadRequestException('Выберите свободную машину нужного типа в филиале заявки');
      }
      preferredVehicleId = preferred.id;
      preferredPlate = preferred.plate;
    }

    const start = toHours(dto.start);
    const end = toHours(dto.end);
    if (end <= start) {
      throw new BadRequestException('Окончание должно быть позже начала.');
    }

    const jobIds = new Set(this.jobs.map((job) => job.id));
    let id = this.requests.reduce((max, request) => Math.max(max, request.id), 1050) + 1;
    while (jobIds.has(id)) id++;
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
    this.assertFleetEditor(actor);
    return this.write(() => this.assignRequestBody(requestId, vehicleId, actor));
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
    this.assertScope(actor, request.branchId);
    if (request.assigned) {
      throw new BadRequestException('Эта заявка уже распределена');
    }

    const vehicle = this.fleet.find((item) => item.id === vehicleId);
    if (
      !vehicle ||
      vehicle.status !== 'ready' ||
      vehicle.category !== request.category ||
      vehicle.branchId !== request.branchId
    ) {
      throw new BadRequestException('Выберите свободную технику подходящего типа в том же филиале');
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

  async assignDriver(
    vehicleId: string,
    dto: AssignDriverDto,
    actor: Actor,
  ): Promise<GarageSnapshot> {
    this.assertFleetEditor(actor);
    return this.write(() => this.assignDriverBody(vehicleId, dto, actor));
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
    this.assertFleetEditor(actor);
    return this.write(() => this.startServiceBody(vehicleId, actor));
  }

  private async startServiceBody(vehicleId: string, actor: Actor): Promise<GarageSnapshot> {
    const vehicle = this.fleet.find((item) => item.id === vehicleId);
    if (!vehicle) {
      throw new NotFoundException('Техника не найдена');
    }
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
    this.assertFleetEditor(actor);
    return this.write(() => this.finishServiceBody(vehicleId, actor));
  }

  private async finishServiceBody(vehicleId: string, actor: Actor): Promise<GarageSnapshot> {
    const vehicle = this.fleet.find((item) => item.id === vehicleId);
    if (!vehicle) {
      throw new NotFoundException('Техника не найдена');
    }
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
    this.assertFleetEditor(actor);
    return this.write(() => this.createVehicleBody(dto, actor));
  }

  private async createVehicleBody(dto: CreateVehicleDto, actor: Actor): Promise<GarageSnapshot> {
    const name = dto.name.trim();
    const plate = dto.plate.trim().replace(/\s+/g, ' ').toUpperCase();
    if (!name || plateKey(plate).length < 3) {
      throw new BadRequestException('Укажите название техники и госномер');
    }
    const capacity = dto.capacity?.trim() || '—';

    if (!this.branches.some((item) => item.id === dto.branchId)) {
      throw new BadRequestException('Неизвестный филиал');
    }
    this.assertScope(actor, dto.branchId);
    if (this.fleet.some((item) => plateKey(item.plate) === plateKey(plate))) {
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
    if (dto.driverId && dto.driverName?.trim()) {
      throw new BadRequestException('Выберите водителя из списка или укажите нового');
    }
    const driver = this.resolveDriverForNewVehicle(dto);
    if (dto.driverId) this.assertDriverInBranch(driver.id, dto.branchId, actor);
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
    this.assertFleetEditor(actor);
    return this.write(() => this.updateVehicleBody(vehicleId, dto, actor));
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
    this.assertScope(actor, vehicle.branchId);

    const plate = dto.plate.trim().replace(/\s+/g, ' ').toUpperCase();
    if (plateKey(plate).length < 3) {
      throw new BadRequestException('Укажите госномер');
    }
    const plateTaken = this.fleet.some((item) => {
      if (item.id === vehicle.id) return false;
      return plateKey(item.plate) === plateKey(plate);
    });
    if (plateTaken) {
      throw new BadRequestException('Техника с таким госномером уже есть в парке');
    }
    if (!isIsoDate(dto.inspectionExpiresAt)) {
      throw new BadRequestException('Некорректная дата техосмотра');
    }
    if (vehicle.inspectionId && dto.inspectionExpiresAt !== vehicle.inspectionExpiresAt) {
      throw new ConflictException(
        'Срок изменился или подтверждён документом. Новый техосмотр загружает механик',
      );
    }
    if (dto.expectedDriverId !== undefined && dto.expectedDriverId !== vehicle.driverId) {
      throw new ConflictException(
        'Водитель изменился. Обновите страницу и заново откройте карточку',
      );
    }
    const driver = this.drivers.find((item) => item.id === vehicle.driverId);
    if (!driver) {
      throw new BadRequestException('У техники нет водителя');
    }

    let updatedDriver = driver;
    if (driver.id !== 'd-unassigned') {
      const { licenseExpiresAt, medicalExamExpiresAt } = dto;
      if (
        !licenseExpiresAt ||
        !medicalExamExpiresAt ||
        !isIsoDate(licenseExpiresAt) ||
        !isIsoDate(medicalExamExpiresAt)
      ) {
        throw new BadRequestException('Некорректная дата прав или медосмотра');
      }
      const snils = dto.snils && normalizeSnils(dto.snils);
      if (!snils) throw new BadRequestException('СНИЛС должен содержать 11 цифр');
      updatedDriver = { ...driver, licenseExpiresAt, medicalExamExpiresAt, snils };
    }

    if (!this.branches.some((item) => item.id === dto.branchId)) {
      throw new BadRequestException('Неизвестный филиал');
    }
    if (dto.branchId !== vehicle.branchId) {
      this.assertScope(actor, dto.branchId);
      if (
        vehicle.status !== 'ready' ||
        this.requests.some((item) => item.assigned === vehicle.id)
      ) {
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
    if (updatedDriver !== driver) {
      this.drivers = this.drivers.map((item) => (item.id === driver.id ? updatedDriver : item));
    }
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
    this.assertFleetEditor(actor);
    return this.write(() => this.createWaybillBody(dto, actor));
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
    if (!driver || driver.id === 'd-unassigned') {
      throw new BadRequestException('У машины не закреплён водитель');
    }
    checkMileage(vehicle, dto.expectedMileage);
    if (
      actor.role !== 'senior_dispatcher' &&
      vehicle.mileage != null &&
      dto.odometerStart !== vehicle.mileage
    ) {
      throw new ConflictException(
        'Пробег изменился. Обновите страницу или обратитесь к старшему диспетчеру',
      );
    }
    const blocked = waybillDocumentProblem(driver, vehicle, dto.validTo);
    if (blocked) {
      throw new BadRequestException(blocked);
    }

    const branch = this.branches.find((item) => item.id === vehicle.branchId);
    if (!branch) throw new BadRequestException('Филиал не найден');
    const number = this.nextWaybillNumber(vehicle.branchId);
    const id = `w-${randomUUID()}`;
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
      // Отметки ставят ответственные сотрудники после фактического осмотра.
      techControlAt: '',
      techControlResult: '',
      techControllerName: '',
      departureAt: '',
      returnAt: undefined,
      odometerStart: dto.odometerStart,
      odometerEnd: dto.odometerEnd ?? undefined,
      driverName: driver.fullName,
      licenseSeries: driver.licenseSeries,
      licenseNumber: driver.licenseNumber,
      licenseIssuedAt: driver.licenseIssuedAt,
      licenseCategory: driver.licenseCategory,
      snils: driver.snils,
      medicalExamAt: '',
      medicalExamResult: '',
      medicName: '',
      carriageKind: SPECIAL_CARRIAGE,
      messageKind: dto.messageKind ?? 'городское',
    };

    this.waybills = [waybill, ...this.waybills];
    this.updateMileageFromWaybill(waybill);
    this.record(
      actor,
      `Выдан путевой № ${number}`,
      `${request.title} · ${vehicle.name} · ${dto.validFrom}–${dto.validTo}`,
      'ready',
      vehicle.branchId,
    );
    return await this.commit(actor);
  }

  async updateWaybill(
    waybillId: string,
    dto: UpdateWaybillDto,
    actor: Actor,
  ): Promise<GarageSnapshot> {
    this.assertFleetEditor(actor);
    return this.write(() => this.updateWaybillBody(waybillId, dto, actor));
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

    if (
      (dto.expectedOdometerStart !== undefined &&
        dto.expectedOdometerStart !== current.odometerStart) ||
      (dto.expectedOdometerEnd !== undefined &&
        dto.expectedOdometerEnd !== (current.odometerEnd ?? null))
    ) {
      throw new ConflictException('Показания в путевом листе изменились. Обновите страницу');
    }
    const odometerStart = dto.odometerStart ?? current.odometerStart;
    const odometerEnd =
      dto.odometerEnd === null ? undefined : (dto.odometerEnd ?? current.odometerEnd);
    const mileageChanged =
      odometerStart !== current.odometerStart || odometerEnd !== current.odometerEnd;
    if (mileageChanged && actor.role !== 'senior_dispatcher') {
      throw new ForbiddenException('Корректировать пробег может только старший диспетчер');
    }
    assertOdometer(odometerStart, odometerEnd);

    const vehicle = this.fleet.find((item) => item.id === current.vehicleId);
    const driver = this.drivers.find((item) => item.id === current.driverId);
    if (!vehicle || !driver || driver.id === 'd-unassigned') {
      throw new BadRequestException('У путевого нет машины или водителя');
    }
    const blocked = waybillDocumentProblem(driver, vehicle, validTo, 'сохранить');
    if (blocked) {
      throw new BadRequestException(blocked);
    }

    // Если карточка уже исправлена отдельно, правка истории не меняет текущее показание.
    const previousReading = current.odometerEnd ?? current.odometerStart;
    if (mileageChanged && (vehicle.mileage == null || vehicle.mileage === previousReading)) {
      this.updateMileageFromWaybill({ ...current, odometerStart, odometerEnd });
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
          }
        : item,
    );
    this.record(
      actor,
      `Обновлён путевой ${current.vehicleBrandModel}`,
      `${validFrom}–${validTo} · пробег ${current.odometerStart}/${current.odometerEnd ?? '—'} → ${odometerStart}/${odometerEnd ?? '—'} км`,
      'ready',
      current.branchId,
    );
    return await this.commit(actor);
  }

  private updateMileageFromWaybill(sheet: Waybill) {
    if (this.waybills.find((entry) => entry.vehicleId === sheet.vehicleId)?.id !== sheet.id) return;
    this.fleet = this.fleet.map((vehicle) =>
      vehicle.id === sheet.vehicleId
        ? { ...vehicle, mileage: sheet.odometerEnd ?? sheet.odometerStart }
        : vehicle,
    );
  }

  async correctMileage(id: string, mileage: number, actor: Actor, expectedMileage?: number | null) {
    if (actor.role !== 'senior_dispatcher')
      throw new ForbiddenException('Пробег меняет старший диспетчер');
    return this.write(() => {
      const vehicle = this.fleet.find((item) => item.id === id);
      if (!vehicle) throw new NotFoundException('Техника не найдена');
      checkMileage(vehicle, expectedMileage);
      this.fleet = this.fleet.map((item) => (item.id === id ? { ...item, mileage } : item));
      this.record(
        actor,
        'Пробег скорректирован',
        vehicle.plate + ' · ' + (vehicle.mileage ?? '—') + ' → ' + mileage + ' км',
        'ready',
        vehicle.branchId,
      );
      return this.commit(actor);
    });
  }

  async addTimesheet(dto: TimesheetDto, actor: Actor) {
    this.assertFleetEditor(actor);
    this.assertScope(actor, dto.branchId);
    return this.write(() => {
      const request =
        dto.requestId == null
          ? undefined
          : this.requests.find(
              (item) => item.id === dto.requestId && item.branchId === dto.branchId,
            );
      const sheet =
        request &&
        this.waybills.find(
          (item) => item.requestId === request.id && item.branchId === dto.branchId,
        );
      const assigned = this.fleet.filter(
        (item) => item.branchId === dto.branchId && item.driverId === dto.driverId,
      );
      if (
        dto.requestId != null &&
        (!request ||
          (sheet
            ? sheet.driverId !== dto.driverId
            : !assigned.some((item) => item.id === request.assigned)))
      ) {
        throw new BadRequestException('Заявка не назначена этому водителю');
      }
      const driver = this.drivers.find((item) => item.id === dto.driverId);
      const driverName = sheet ? sheet.driverName : driver?.fullName;
      if (!driverName || dto.driverId === 'd-unassigned' || (!sheet && !assigned.length)) {
        throw new BadRequestException('Выберите водителя подразделения');
      }
      if (!isIsoDate(dto.workDate)) throw new BadRequestException('Некорректная дата работы');
      const day = this.timesheet.filter(
        (entry) => entry.driverId === dto.driverId && entry.workDate === dto.workDate,
      );
      if (
        day.some(
          (entry) =>
            entry.type === dto.type &&
            entry.requestId === (dto.requestId ?? undefined) &&
            entry.branchId === dto.branchId,
        )
      ) {
        throw new ConflictException('Такая запись за этот день уже есть');
      }
      if (
        day.reduce(
          (sum, entry) => sum + Math.round(entry.hours * 100),
          Math.round(dto.hours * 100),
        ) > 2400
      ) {
        throw new BadRequestException('В табеле не может быть больше 24 часов в сутки');
      }
      const entry: TimesheetEntry = {
        id: randomUUID(),
        driverId: dto.driverId,
        driverName,
        month: dto.workDate.slice(0, 7),
        workDate: dto.workDate,
        branchId: dto.branchId,
        hours: dto.hours,
        type: dto.type,
        note: dto.note?.trim() ?? '',
        requestId: dto.requestId ?? undefined,
      };
      this.timesheet = [entry, ...this.timesheet];
      this.record(
        actor,
        'Запись в табеле',
        driverName + ' · ' + entry.workDate + ' · ' + entry.hours + ' ч',
        'ready',
        dto.branchId,
      );
      return this.commit(actor);
    });
  }

  async uploadInspection(
    id: string,
    expiresAt: string,
    bytes: Buffer,
    actor: Actor,
    expectedId?: string,
  ) {
    if (actor.role !== 'mechanic') throw new ForbiddenException('Техосмотр загружает механик');
    return this.write(() => {
      const vehicle = this.fleet.find((item) => item.id === id);
      if (!vehicle) throw new NotFoundException('Техника не найдена');
      this.assertScope(actor, vehicle.branchId);
      if (!isIsoDate(expiresAt)) throw new BadRequestException('Некорректный срок техосмотра');
      if (expectedId !== undefined && expectedId !== (vehicle.inspectionId ?? '')) {
        throw new ConflictException('Техосмотр уже заменён. Обновите страницу перед загрузкой');
      }
      const file: InspectionFile = {
        id: randomUUID(),
        mime: inspectionMime(bytes),
        content: Uint8Array.from(bytes),
        vehicleId: id,
        uploadedBy: actor.id,
      };
      this.fleet = this.fleet.map((item) =>
        item.id === id ? { ...item, inspectionId: file.id, inspectionExpiresAt: expiresAt } : item,
      );
      this.record(
        actor,
        'Загружен техосмотр',
        vehicle.plate + ' · до ' + expiresAt,
        'ready',
        vehicle.branchId,
      );
      return this.commit(actor, undefined, file);
    });
  }

  async downloadInspection(id: string, actor: Actor) {
    if (actor.role !== 'mechanic') this.assertFleetEditor(actor);
    const vehicle = (this.beforeWrite?.fleet ?? this.fleet).find((item) => item.id === id);
    if (!vehicle) throw new NotFoundException('Техника не найдена');
    this.assertScope(actor, vehicle.branchId);
    if (!vehicle.inspectionId) throw new NotFoundException('Нет документа');
    const file = this.db
      ? await this.db.readInspection(vehicle.inspectionId)
      : this.inspectionFiles.get(id);
    if (!file) throw new NotFoundException('Обновите карточку техники');
    return file;
  }

  async exportExcel(actor: Actor) {
    this.assertFleetEditor(actor);
    const snapshot = this.getSnapshot(actor);
    return {
      filename: garageExcelFilename(snapshot),
      buffer: await buildGarageExcel(snapshot),
    };
  }

  private currentState(): GarageDbState {
    return {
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
    };
  }

  private applyState(state: GarageDbState) {
    Object.assign(this, state);
  }

  // Все изменения заменяют массивы. До фиксации транзакции чтение видит прежние ссылки.
  private write<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.writeTail.then(async () => {
      this.beforeWrite = this.currentState();
      try {
        return await operation();
      } catch (error) {
        if (this.beforeWrite) this.applyState(this.beforeWrite);
        if (this.db && error instanceof ConflictException) {
          this.applyState(await this.db.load());
        }
        throw error;
      } finally {
        this.beforeWrite = null;
        this.pendingAudit = null;
      }
    });
    this.writeTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async commit(
    actor: Actor,
    revoke?: { staffId: string; keepSessionId: string | null },
    inspection?: InspectionFile,
  ): Promise<GarageSnapshot> {
    if (this.db) {
      await this.db.save(this.currentState(), this.passwords, {
        audit: this.pendingAudit,
        revoke,
        inspection,
      });
      this.passwords.clear();
    } else if (inspection) {
      this.inspectionFiles.set(inspection.vehicleId, inspection);
    }
    if (revoke) {
      this.dropOtherSessions(revoke.staffId, revoke.keepSessionId);
      this.loginFailures.delete(revoke.staffId);
    }
    this.beforeWrite = null;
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
      this.fleet.filter((item) => item.driverId === driverId).map((item) => item.branchId),
    );
    if (!homes.has(branchId)) {
      throw new BadRequestException('Водитель закреплён за другим филиалом');
    }
  }

  private assertFleetEditor(actor: Actor) {
    if (actor.role === 'dispatcher' || isTransportUnitRole(actor.role)) return;
    throw new ForbiddenException('Технику правит диспетчер');
  }

  private assertScope(actor: Actor, branchId: string) {
    const scope = branchScope(actor);
    if (scope !== null && scope !== branchId) {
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
        licenseIssuedAt: '',
        licenseExpiresAt: '',
        medicalExamExpiresAt: '',
        snils: '',
      };
      this.drivers = [...this.drivers, created];
      return created;
    }

    if (!dto.licenseExpiresAt || !dto.medicalExamExpiresAt) {
      throw new BadRequestException('Укажите срок прав и медосмотра нового водителя');
    }

    const created: Driver = {
      id: `d-${randomUUID()}`,
      fullName,
      initials: initialsFromName(fullName),
      licenseCategory: '—',
      licenseSeries: '—',
      licenseNumber: '—',
      licenseIssuedAt: '',
      licenseExpiresAt: dto.licenseExpiresAt,
      medicalExamExpiresAt: dto.medicalExamExpiresAt,
      snils: '',
    };
    this.drivers = [...this.drivers, created];
    return created;
  }

  private addEvent(title: string, detail: string, type: GarageEvent['type'], branchId: string) {
    this.events = [{ time: garageClock().time, title, detail, type, branchId }, ...this.events];
  }
}

function scopeSnapshot(snapshot: GarageSnapshot, branchId: string): GarageSnapshot {
  const branch = snapshot.branches.find((item) => item.id === branchId);
  if (!branch) throw new ForbiddenException('Нет доступа к филиалу');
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
    timesheet: snapshot.timesheet.filter((item) => item.branchId === branchId),
    staff: snapshot.staff.filter((item) => item.branchId === branchId),
    branches: [branch],
    events: snapshot.events.filter((item) => item.branchId === branchId),
  };
}
