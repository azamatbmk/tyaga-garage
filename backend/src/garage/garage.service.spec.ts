import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { actorFromStaff, type Actor } from './actor.js';
import { GarageService } from './garage.service.js';
import { DEMO_PASSWORD } from './password.js';
import { DEMO_STAFF } from './seed.js';
import {
  TEST_DRIVERS,
  TEST_FLEET,
  TEST_REQUESTS,
  TEST_WAYBILLS,
} from './test-fixtures.js';

function asActor(id: string): Actor {
  const user = DEMO_STAFF.find((item) => item.id === id);
  if (!user) throw new Error(id);
  return actorFromStaff(user);
}

const TU = asActor('u-senior-dispatcher');

function serviceWithFixtures() {
  const service = new GarageService();
  service.loadSeed({
    fleet: TEST_FLEET,
    drivers: TEST_DRIVERS,
    requests: TEST_REQUESTS,
    waybills: TEST_WAYBILLS,
  });
  return service;
}

describe('GarageService', () => {
  let service: GarageService;

  beforeEach(() => {
    service = serviceWithFixtures();
  });

  it('isolates applicants, read-only branch chiefs and dispatcher data', async () => {
    const applicant = asActor('u-dept');
    const chief = asActor('u-chief');
    const own = service.getSnapshot(applicant);
    expect(own.requests).toEqual([]);
    expect(own.drivers).toEqual([]);
    expect(own.waybills).toEqual([]);
    expect(service.getSnapshot(chief).requests).toHaveLength(1);
    expect(service.getSnapshot(chief).waybills).toEqual([]);
    expect(service.getSnapshot(asActor('u-dispatcher')).dispatchers).toHaveLength(1);
    await expect(service.createRequest({
      title: 'Нет прав', location: 'База', category: 'Самосвал',
      start: '08:00', end: '09:00', urgent: false,
    }, chief)).rejects.toThrow(ForbiddenException);
    await expect(service.createVehicle({
      name: 'Тест', plate: 'А 123 ВВ', branchId: 'b-vlad',
      category: 'Самосвал', inspectionExpiresAt: '2028-01-01',
    }, applicant)).rejects.toThrow(ForbiddenException);
    await expect(service.exportExcel(chief)).rejects.toThrow(ForbiddenException);
  });

  it('serializes competing assignments and leaves only one job', async () => {
    const results = await Promise.allSettled([
      service.assignRequest(1049, '05', TU),
      service.assignRequest(1049, '05', TU),
    ]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(service.getSnapshot(TU).jobs.filter((job) => job.id === 1049)).toHaveLength(1);
  });

  it('never issues a waybill for an unassigned driver', async () => {
    const snapshot = await service.createVehicle({
      name: 'Без водителя', plate: 'Т 123 ТТ', category: 'Мини-погрузчик',
      branchId: 'b-vlad', inspectionExpiresAt: '2028-11-01',
    }, TU);
    const vehicle = snapshot.fleet[0];
    if (!vehicle) throw new Error('Нет техники');
    await service.assignRequest(1049, vehicle.id, TU);
    await expect(service.createWaybill({
      requestId: 1049, validFrom: '2026-09-10', validTo: '2026-09-12', odometerStart: 0,
    }, TU)).rejects.toThrow(/водитель/);
  });

  it('throttles failed logins across both employee name and id', async () => {
    const employee = asActor('u-dispatcher');
    for (let i = 0; i < 8; i++) {
      await expect(service.openSession(employee.name, 'wrong')).rejects.toThrow(UnauthorizedException);
    }
    await expect(service.openSession(employee.id, DEMO_PASSWORD)).rejects.toThrow(/много попыток/);
  });

  it('exposes fuel transactions exclusively to the chief and senior dispatcher', async () => {
    service.loadSeed({ fuelings: [
      { id: 'check', vehicleId: '01', source: 'cheque', liters: 42, fueledAt: '2026-01-02' },
      { id: 'card', vehicleId: '01', source: 'program', liters: 30, fueledAt: '2026-01-03' },
    ] });
    for (const employee of DEMO_STAFF) {
      const visible = employee.role === 'transport_chief' || employee.role === 'senior_dispatcher';
      expect(service.getSnapshot(employee).fuelings).toHaveLength(visible ? 2 : 0);
    }
    const updated = await service.startService('05', asActor('u-dispatcher'));
    expect(updated.fuelings).toEqual([]);
  });

  it('restricts mileage corrections including the waybill route', async () => {
    const dispatcher = asActor('u-dispatcher');
    await expect(service.correctMileage('01', 125000, dispatcher)).rejects.toThrow(ForbiddenException);
    await expect(service.updateWaybill('w-01', { odometerStart: 10 }, dispatcher)).rejects.toThrow(ForbiddenException);
    await expect(service.updateWaybill('w-01', { odometerEnd: 200000 }, asActor('u-transport-chief'))).rejects.toThrow(ForbiddenException);
    const changed = await service.correctMileage('01', 125000, TU);
    expect(changed.fleet.find((item) => item.id === '01')?.mileage).toBe(125000);
    expect(changed.waybills).toEqual(TEST_WAYBILLS);
  });

  it('uses the corrected mileage on the next waybill and rejects stale readings', async () => {
    const actor = asActor('u-dispatcher');
    await service.assignRequest(1049, '05', actor);
    await service.correctMileage('05', 50100, TU);
    const data = {requestId:1049, validFrom:'2026-09-10', validTo:'2026-09-10', odometerStart:50100};
    await expect(service.createWaybill({...data, odometerStart:100}, actor)).rejects.toThrow(/Пробег/);
    const next = await service.createWaybill({...data, odometerEnd:50150}, actor);
    expect(next.fleet.find((v) => v.id === '05')?.mileage).toBe(50150);
  });

  it('checks assigned driver, branch and daily limits for timesheet entries', async () => {
    const dispatcher = asActor('u-dispatcher');
    const data = { driverId: 'd01', branchId: 'b-vlad', workDate: '2027-01-01', type: 'regular', hours: 8 } as const;
    await expect(service.addTimesheet(data, asActor('u-mechanic'))).rejects.toThrow(ForbiddenException);
    await expect(service.addTimesheet(data, asActor('u-dispatcher-prav'))).rejects.toThrow(ForbiddenException);
    await expect(service.addTimesheet({...data, requestId: 1049}, dispatcher)).rejects.toThrow(/Заявка/);
    await service.assignRequest(1049, '05', dispatcher);
    const entry = { ...data, requestId: 1049 };
    const saved = await service.addTimesheet(entry, dispatcher);
    expect(saved.timesheet[0]).toMatchObject({ ...entry, month: '2027-01' });
    await expect(service.addTimesheet(entry, dispatcher)).rejects.toThrow(/уже есть/);
    await expect(service.addTimesheet({...data, type: 'overtime', hours: 17}, TU)).rejects.toThrow(/24/);
    await service.addTimesheet({...data, type: 'overtime', hours: 2.5}, TU);
    await service.assignDriver('06', { driverId: 'd01' }, TU);
    expect(service.getSnapshot(asActor('u-dispatcher-prav')).timesheet).toEqual([]);
    expect(service.getSnapshot(TU).timesheet).toHaveLength(2);
  });

  it('keeps GUP separate from the transport unit global scope', async () => {
    const snapshot = await service.createRequest({
      branchId: 'b-gup', category: 'Самосвал', title: 'Проба', location: 'Адрес',
      start: '08:00', end: '09:00', urgent: false,
    }, TU);
    expect(snapshot.requests[0]?.branchId).toBe('b-gup');
    expect(service.getSnapshot(asActor('u-dispatcher')).requests).toEqual(TEST_REQUESTS);
  });

  it('keeps hours with the driver named on the issued waybill after reassignment', async () => {
    await service.assignRequest(1049, '05', TU);
    await service.createWaybill({
      requestId: 1049, validFrom: '2026-09-10', validTo: '2026-09-10', odometerStart: 1300,
    }, TU);
    await service.assignDriver('05', { driverId: 'd02' }, TU);
    await service.assignDriver('01', { driverId: 'd02' }, TU);
    const dto = { requestId: 1049, driverId: 'd01', branchId: 'b-vlad',
      workDate: '2026-09-10', type: 'regular', hours: 7.25 } as const;
    const dispatcher = asActor('u-dispatcher');
    await expect(service.addTimesheet({...dto, driverId:'d02'}, dispatcher)).rejects.toThrow(/Заявка/);
    const saved = await service.addTimesheet(dto, dispatcher);
    expect(saved.drivers.some((d) => d.id === dto.driverId)).toBe(false);
    expect(saved.timesheet[0]).toMatchObject({...dto, driverName: 'Тест Водитель'});
    expect(service.getSnapshot(asActor('u-dispatcher-prav')).timesheet).toHaveLength(0);
  });

  it('keeps a later manual reading when editing a historical sheet', async () => {
    await service.correctMileage('01', 1870, TU);
    await service.updateWaybill('w-01', {odometerEnd: 1200, expectedOdometerEnd: null}, TU);
    await expect(service.updateWaybill('w-01', {odometerEnd: 1400, expectedOdometerEnd: null}, TU))
      .rejects.toThrow(/Показания/);
    const saved = service.getSnapshot(TU);
    expect(saved.fleet.find((v) => v.id === '01')?.mileage).toBe(1870);
    expect(saved.waybills[0]?.odometerEnd).toBe(1200);
  });

  it('restricts a GUP dispatcher to their own equipment, staff and requests', async () => {
    const name = 'Тест ГУП';
    await service.createStaff({name, role:'dispatcher', branchId:'b-gup', password:'gup-local-test'}, asActor('u-transport-chief'));
    const employee = await service.actorBySession(await service.openSession(name, 'gup-local-test'));
    if (!employee) throw new Error('Ожидался диспетчер ГУП');
    const data = {category:'Самосвал', title:'Работы', location:'ГУП', start:'09:00', end:'11:00', urgent:false};
    await expect(service.createRequest({...data, branchId:'b-vlad'},employee)).rejects.toThrow(ForbiddenException);
    await service.createRequest(data,employee);
    const view = await service.createVehicle({
      category:'Самосвал', name:'Тест ГУП', plate:'Т 555 ТТ', inspectionExpiresAt:'2030-01-01', branchId:'b-gup',
    },employee);
    expect(view.branches.map(b=>b.id)).toEqual(['b-gup']);
    expect(view.staff.map(s=>s.id)).toEqual([employee.id]);
    expect(view.requests.map(r=>r.branchId)).toEqual(['b-gup']);
    expect(view.fleet.map(v=>v.branchId)).toEqual(['b-gup']);
    expect(service.getSnapshot(TU).fleet).toHaveLength(TEST_FLEET.length+1);
  });

  it('does not expose legacy timesheet rows without a verified branch', () => {
    service.loadSeed({ timesheet: [{id:'old', driverId:'d01', month:'2026-02', hours:1, type:'weekend', note:''}] });
    expect(service.getSnapshot(TU).timesheet).toHaveLength(1);
    expect(service.getSnapshot(asActor('u-dispatcher')).timesheet).toEqual([]);
  });

  it('starts with one vehicle per local branch and an empty GUP', async () => {
    const empty = new GarageService().getSnapshot(TU);
    expect(empty.fleet).toHaveLength(9);
    expect(empty.drivers).toHaveLength(9);
    expect(new Set(empty.fleet.map((item) => item.branchId)).size).toBe(9);
    expect(empty.waybills).toEqual([]);
    expect(empty.demo).toBe(false);
    expect(empty.branches).toHaveLength(10);
    expect(empty.branches[0]?.name).toBe('Владикавказский');
    expect(empty.branches.some((item) => item.id === 'gup')).toBe(false);
    expect(empty.staff.filter((item) => item.branchId === 'gup')).toHaveLength(3);
  });

  it('assigns a ready vehicle of the matching category', async () => {
    const snapshot = await service.assignRequest(1049, '05', TU);
    const request = snapshot.requests.find((item) => item.id === 1049);
    const vehicle = snapshot.fleet.find((item) => item.id === '05');

    expect(request?.assigned).toBe('05');
    expect(vehicle?.status).toBe('reserved');
    expect(snapshot.jobs.some((job) => job.id === 1049 && job.vehicle === '05')).toBe(true);
  });

  it('rejects an already assigned request', async () => {
    await service.assignRequest(1049, '05', TU);
    await expect(service.assignRequest(1049, '05', TU)).rejects.toThrow(BadRequestException);
  });

  it('rejects assigning a vehicle from another branch', async () => {
    await expect(service.assignRequest(1049, '11', TU)).rejects.toThrow(BadRequestException);
  });

  it('creates a request for any time of day', async () => {
    const snapshot = await service.createRequest({
      title: 'Проба котлована',
      location: 'ЖК Тест',
      category: 'Экскаватор-погрузчик',
      start: '13:00',
      end: '17:00',
      urgent: false,
    }, asActor('u-dept'));

    expect(snapshot.requests[0]).toMatchObject({
      id: 1051,
      title: 'Проба котлована',
      category: 'Экскаватор-погрузчик',
    });
  });

  it('accepts a request in the evening', async () => {
    const snapshot = await service.createRequest({
      title: 'Вечерние работы',
      location: 'База',
      category: 'Экскаватор-погрузчик',
      start: '21:00',
      end: '23:30',
      urgent: false,
    }, asActor('u-dept'));

    expect(snapshot.requests[0]).toMatchObject({
      title: 'Вечерние работы',
      start: 21,
      end: 23.5,
    });
  });

  it('rejects an invalid clock time', async () => {
    await expect(service.createRequest({
        title: 'Ночные работы',
        location: 'База',
        category: 'Экскаватор-погрузчик',
        start: '08:99',
        end: '17:00',
        urgent: false,
      }, asActor('u-dept')),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns a vehicle from service to the ready pool', async () => {
    const snapshot = await service.finishService('06', TU);
    expect(snapshot.fleet.find((item) => item.id === '06')?.status).toBe('ready');
  });

  it('sends a free vehicle to service and rejects one that is out or already there', async () => {
    await expect(service.startService('01', asActor('u-mechanic'))).rejects.toThrow(/диспетчер/);
    await expect(service.finishService('06', asActor('u-mechanic'))).rejects.toThrow(/диспетчер/);
    service.loadSeed({
      jobs: [
        {
          id: 1,
          vehicle: '01',
          title: 'Выезд',
          location: 'База',
          start: 8,
          end: 12,
          tone: 'lime',
        },
      ],
    });
    const sent = await service.startService('01', TU);
    expect(sent.fleet.find((item) => item.id === '01')?.status).toBe('service');
    expect(sent.jobs.some((item) => item.vehicle === '01')).toBe(false);
    expect(sent.events[0]?.title).toBe('Тест Экскаватор: на обслуживании');
    await expect(service.startService('01', TU)).rejects.toThrow(/уже на обслуживании/);

    await service.assignRequest(1049, '05', TU);
    await expect(service.startService('05', TU)).rejects.toThrow(/снимите/);
    await expect(service.startService('01', asActor('u-dispatcher-prav'))).rejects.toThrow(
      ForbiddenException,
    );

    service.loadSeed({
      fleet: TEST_FLEET.map((item) => (item.id === '11' ? { ...item, status: 'working' } : item)),
    });
    await expect(service.startService('11', TU)).rejects.toThrow(/снимите/);
  });

  it('reassigns a driver on a vehicle', async () => {
    const snapshot = await service.assignDriver('01', { driverId: 'd02' }, TU);
    const vehicle = snapshot.fleet.find((item) => item.id === '01');
    expect(vehicle?.driverId).toBe('d02');
    expect(vehicle?.driver).toBe('Другой Водитель');
  });

  it('attaches creator and branch when creating a request', async () => {
    const snapshot = await service.createRequest({
      title: 'От механика',
      location: 'База',
      category: 'Экскаватор-погрузчик',
      start: '13:00',
      end: '17:00',
      urgent: false,
    }, asActor('u-mechanic'));
    expect(snapshot.requests[0]).toMatchObject({
      creatorId: 'u-mechanic',
      branchId: 'b-vlad',
    });
  });

  it('lets GUP dispatcher create a request for a chosen branch', async () => {
    const snapshot = await service.createRequest({
      title: 'От ГУП',
      location: 'Беслан',
      category: 'Бульдозер',
      start: '13:00',
      end: '17:00',
      urgent: false,
      branchId: 'b-prav',
    }, TU);
    expect(snapshot.requests[0]).toMatchObject({
      creatorId: 'u-senior-dispatcher',
      branchId: 'b-prav',
      category: 'Бульдозер',
    });
  });

  it('rejects GUP create without branchId', async () => {
    await expect(service.createRequest({
        title: 'Без филиала',
        location: 'База',
        category: 'Экскаватор-погрузчик',
        start: '13:00',
        end: '17:00',
        urgent: false,
      }, TU),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects preferred vehicle that is not ready', async () => {
    await expect(service.createRequest({
        title: 'Занятая машина',
        location: 'Объект',
        category: 'Бульдозер',
        start: '13:00',
        end: '17:00',
        urgent: false,
        branchId: 'b-prav',
        preferredVehicleId: '06',
      }, TU),
    ).rejects.toThrow(BadRequestException);
  });

  it('creates a waybill from an assigned request and keeps its number', async () => {
    await service.assignRequest(1049, '05', TU);
    const snapshot = await service.createWaybill({
      requestId: 1049,
      validFrom: '2026-09-15',
      validTo: '2026-09-20',
      odometerStart: 50100,
      messageKind: 'пригородное',
    }, TU);
    expect(snapshot.waybills[0]).toMatchObject({
      number: 2,
      requestId: 1049,
      requestTitle: 'Тестовая заявка',
      vehicleId: '05',
      techControlResult: '',
      medicalExamResult: '',
      departureAt: '',
      driverName: 'Тест Водитель',
      validFrom: '2026-09-15',
      validTo: '2026-09-20',
      odometerStart: 50100,
      messageKind: 'пригородное',
    });
    await service.assignDriver('05', { driverId: 'd02' }, TU);
    const kept = service.getSnapshot(TU).waybills.find((item) => item.requestId === 1049);
    expect(kept?.driverName).toBe('Тест Водитель');
    expect(kept?.number).toBe(2);
    await expect(service.createWaybill({
        requestId: 1049,
        validFrom: '2026-09-15',
        validTo: '2026-09-16',
        odometerStart: 100,
      }, TU),
    ).rejects.toThrow(/уже выдан/);
  });

  it('numbers waybills inside one branch and hides them from another', async () => {
    await service.assignRequest(1049, '05', TU);
    const issued = await service.createWaybill({
      requestId: 1049,
      validFrom: '2026-09-15',
      validTo: '2026-09-16',
      odometerStart: 100,
    }, TU);
    const sheet = issued.waybills.find((item) => item.requestId === 1049);
    expect(sheet?.number).toBe(2);
    expect(sheet?.branchId).toBe('b-vlad');

    const prav = asActor('u-dispatcher-prav');
    expect(service.getSnapshot(prav).waybills.some((item) => item.id === sheet?.id)).toBe(false);
    if (!sheet) throw new Error('Путевой не найден');
    await expect(service.updateWaybill(sheet.id, { odometerEnd: 200 }, prav),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects a waybill without assigned equipment', async () => {
    await expect(service.createWaybill({
        requestId: 1049,
        validFrom: '2026-09-15',
        validTo: '2026-09-16',
        odometerStart: 100,
      }, TU),
    ).rejects.toThrow(/назначьте технику/);
  });

  it('updates waybill period and odometer', async () => {
    const snapshot = await service.updateWaybill('w-01', {
      validFrom: '2026-09-01',
      validTo: '2026-09-30',
      odometerStart: 124600,
      odometerEnd: 125000,
    }, TU);
    const waybill = snapshot.waybills.find((item) => item.id === 'w-01');
    expect(waybill).toMatchObject({
      validFrom: '2026-09-01',
      validTo: '2026-09-30',
      odometerStart: 124600,
      odometerEnd: 125000,
    });
  });

  it('rejects a waybill when a document does not cover the period', async () => {
    service.loadSeed({
      fleet: TEST_FLEET.map((item) =>
        item.id === '05' ? { ...item, inspectionExpiresAt: '2026-09-16' } : item,
      ),
      drivers: TEST_DRIVERS.map((item) =>
        item.id === 'd01' ? { ...item, licenseExpiresAt: '2026-09-10' } : item,
      ),
      requests: TEST_REQUESTS,
    });

    await service.assignRequest(1049, '05', TU);
    await expect(service.createWaybill({
        requestId: 1049,
        validFrom: '2026-09-15',
        validTo: '2026-09-20',
        odometerStart: 100,
      }, TU),
    ).rejects.toThrow(/права Тест Водитель/);
  });

  it('rejects inverted waybill period', async () => {
    await expect(service.createWaybill({
        requestId: 1049,
        validFrom: '2026-09-20',
        validTo: '2026-09-15',
        odometerStart: 100,
      }, TU),
    ).rejects.toThrow(BadRequestException);
  });

  it('creates a vehicle in a branch park', async () => {
    const empty = new GarageService();
    const snapshot = await empty.createVehicle({
      name: 'JCB 3CX',
      category: 'Экскаватор-погрузчик',
      plate: 'А 123 АА · 15',
      branchId: 'b-vlad',
      capacity: 'Ковш 1 м³',
      inspectionExpiresAt: '2028-01-01',
    }, TU);
    expect(snapshot.fleet[0]).toMatchObject({
      name: 'JCB 3CX',
      category: 'Экскаватор-погрузчик',
      branchId: 'b-vlad',
      status: 'ready',
      driver: 'Не назначен',
    });
    expect(snapshot.drivers.some((item) => item.id === 'd-unassigned')).toBe(true);
  });

  it('hides other branches and rejects a foreign driver or a fake date', async () => {
    const prav = asActor('u-dispatcher-prav');
    const snapshot = service.getSnapshot(prav);
    expect(snapshot.branches.map((item) => item.id)).toEqual(['b-prav']);
    expect(snapshot.fleet.every((item) => item.branchId === 'b-prav')).toBe(true);
    await expect(service.assignDriver('06', { driverId: 'd01' }, prav)).rejects.toThrow(
      /другим филиалом/,
    );
    await expect(
      service.createVehicle({
        name: 'Новая',
        category: 'Самосвал',
        plate: 'Х 100 ХХ 15',
        branchId: 'b-prav',
        inspectionExpiresAt: '2026-02-31',
      }, prav),
    ).rejects.toThrow(/техосмотра/);
  });

  it('rejects a foreign branch and a wrong password', async () => {
    await expect(service.assignRequest(1049, '05', asActor('u-dispatcher-prav'))).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.openSession('u-mechanic', 'не-тот')).rejects.toThrow(UnauthorizedException);
    const sessionId = await service.openSession('u-mechanic', DEMO_PASSWORD);
    expect((await service.actorBySession(sessionId))?.id).toBe('u-mechanic');
  });

  it('rejects duplicate plate', async () => {
    const empty = new GarageService();
    await empty.createVehicle({
      name: 'A',
      category: 'Самосвал',
      plate: 'М 001 ММ 15',
      branchId: 'b-vlad',
      inspectionExpiresAt: '2028-01-01',
    }, TU);
    await expect(empty.createVehicle({
        name: 'B',
        category: 'Самосвал',
      plate: 'м 001 мм 15',
      branchId: 'b-prav',
      inspectionExpiresAt: '2028-01-01',
    }, TU),
    ).rejects.toThrow(BadRequestException);
  });

  it('adds a staff member by the transport chief and accepts the new password', async () => {
    const chief = asActor('u-transport-chief');
    const snapshot = await service.createStaff(
      {
        name: 'Ирина Гогаева',
        role: 'dispatcher',
        branchId: 'b-vlad',
        password: 'secret-pass',
      },
      chief,
    );
    expect(snapshot.staff.some((item) => item.name === 'Ирина Гогаева')).toBe(true);
    expect((await service.actorBySession(await service.openSession('Ирина Гогаева', 'secret-pass')))?.role).toBe(
      'dispatcher',
    );
    await expect(
      service.createStaff(
        { name: 'Лишний', role: 'mechanic', branchId: 'b-vlad', password: 'secret-pass' },
        TU,
      ),
    ).rejects.toThrow(ForbiddenException);

    const oldSession = await service.openSession('Алан Бероев', DEMO_PASSWORD);
    await service.changePassword(
      { currentPassword: DEMO_PASSWORD, nextPassword: 'fresh-password' },
      chief,
      oldSession,
    );
    expect(await service.actorBySession(oldSession)).toBeTruthy();
    await expect(service.openSession('Алан Бероев', DEMO_PASSWORD)).rejects.toThrow(UnauthorizedException);
    expect(await service.actorBySession(await service.openSession('Алан Бероев', 'fresh-password'))).toBeTruthy();

    const created = snapshot.staff.find((item) => item.name === 'Ирина Гогаева');
    if (!created) throw new Error('сотрудник не создан');
    const colleagueSession = await service.openSession('Ирина Гогаева', 'secret-pass');
    await service.resetStaffPassword(created.id, 'another-pass', chief);
    expect(await service.actorBySession(colleagueSession)).toBeNull();
    expect(await service.actorBySession(await service.openSession('Ирина Гогаева', 'another-pass'))).toBeTruthy();
  });

  it('does not apply the previous driver’s documents after reassignment', async () => {
    const before = await service.assignDriver('01', { driverId: 'd02' }, TU);
    const card = {
      plate: 'А 999 АА · 15',
      branchId: 'b-vlad',
      inspectionExpiresAt: '2029-01-01',
      expectedDriverId: 'd01',
      licenseExpiresAt: '2029-01-01',
      medicalExamExpiresAt: '2029-01-01',
      snils: '11223344595',
    };
    await expect(service.updateVehicle('01', card, TU)).rejects.toThrow(/Водитель изменился/);
    const after = service.getSnapshot(TU);
    expect(after.drivers).toEqual(before.drivers);
    expect(after.fleet).toEqual(before.fleet);
    await expect(service.updateVehicle('01', {
      ...card, expectedDriverId: 'd02', snils: '11223344595abc',
    }, TU)).rejects.toThrow(/СНИЛС/);
  });

  it('updates the vehicle card and the shared driver documents', async () => {
    const snapshot = await service.updateVehicle(
      '01',
      {
        plate: 'а 100 аа · 15',
        branchId: 'b-vlad',
        inspectionExpiresAt: '2029-05-01',
        licenseExpiresAt: '2029-06-01',
        medicalExamExpiresAt: '2029-07-01',
        snils: '11223344595',
      },
      TU,
    );
    expect(snapshot.fleet.find((item) => item.id === '01')).toMatchObject({
      plate: 'А 100 АА · 15',
      branchId: 'b-vlad',
      inspectionExpiresAt: '2029-05-01',
    });
    expect(snapshot.drivers.find((item) => item.id === 'd01')).toMatchObject({
      licenseExpiresAt: '2029-06-01',
      medicalExamExpiresAt: '2029-07-01',
      snils: '112-233-445 95',
    });
    expect(snapshot.fleet.find((item) => item.id === '05')?.driverId).toBe('d01');
    expect(snapshot.waybills.find((item) => item.id === 'w-01')).toMatchObject({
      vehiclePlate: 'А 001 АА · 15',
      snils: '000-000-000 00',
    });
  });

  it('rejects a bad vehicle card and a branch move while the vehicle is assigned', async () => {
    const card = {
      plate: 'А 001 АА · 15',
      branchId: 'b-vlad',
      inspectionExpiresAt: '2028-01-01',
      licenseExpiresAt: '2028-01-01',
      medicalExamExpiresAt: '2028-01-01',
      snils: '000-000-000 00',
    };
    await expect(service.updateVehicle('01', card, asActor('u-mechanic'))).rejects.toThrow(/диспетчер/);
    await expect(service.updateVehicle('01', card, asActor('u-dispatcher-prav'))).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      service.updateVehicle('01', { ...card, plate: 'Е 005 ЕЕ · 15' }, TU),
    ).rejects.toThrow(/госномером/);
    await expect(
      service.updateVehicle('01', { ...card, inspectionExpiresAt: '2026-02-31' }, TU),
    ).rejects.toThrow(/техосмотра/);
    await expect(service.updateVehicle('01', { ...card, snils: '123' }, TU)).rejects.toThrow(/СНИЛС/);

    await service.assignRequest(1049, '05', TU);
    await expect(
      service.updateVehicle(
        '05',
        {
          plate: 'Е 005 ЕЕ · 15',
          branchId: 'b-prav',
          inspectionExpiresAt: '2028-01-01',
          licenseExpiresAt: '2028-01-01',
          medicalExamExpiresAt: '2028-01-01',
          snils: '000-000-000 00',
        },
        TU,
      ),
    ).rejects.toThrow(/снимите/);

    service.loadSeed({
      fleet: TEST_FLEET.map((item) => (item.id === '11' ? { ...item, status: 'working' } : item)),
    });
    await expect(
      service.updateVehicle(
        '11',
        {
          plate: 'О 011 ОО · 15',
          branchId: 'b-prav',
          inspectionExpiresAt: '2028-01-01',
          licenseExpiresAt: '2028-01-01',
          medicalExamExpiresAt: '2028-01-01',
          snils: '000-000-000 01',
        },
        TU,
      ),
    ).rejects.toThrow(/снимите/);
    service.loadSeed({ fleet: TEST_FLEET });

    const moved = await service.updateVehicle(
      '11',
      {
        plate: 'О 011 ОО · 15',
        branchId: 'b-prav',
        inspectionExpiresAt: '2028-03-01',
        licenseExpiresAt: '2028-04-01',
        medicalExamExpiresAt: '2028-05-01',
        snils: '00000000001',
      },
      TU,
    );
    expect(moved.fleet.find((item) => item.id === '11')).toMatchObject({
      branchId: 'b-prav',
      inspectionExpiresAt: '2028-03-01',
    });
    expect(moved.drivers.find((item) => item.id === 'd02')?.snils).toBe('000-000-000 01');
  });
});
