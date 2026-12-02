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

  it('starts with one vehicle per branch from seed', async () => {
    const empty = new GarageService().getSnapshot();
    expect(empty.fleet).toHaveLength(9);
    expect(empty.drivers).toHaveLength(9);
    expect(new Set(empty.fleet.map((item) => item.branchId)).size).toBe(9);
    expect(empty.waybills).toEqual([]);
    expect(empty.demo).toBe(false);
    expect(empty.branches).toHaveLength(9);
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
      driverName: 'Тест Водитель',
      validFrom: '2026-09-15',
      validTo: '2026-09-20',
      odometerStart: 50100,
      messageKind: 'пригородное',
    });
    await service.assignDriver('05', { driverId: 'd02' }, TU);
    const kept = service.getSnapshot().waybills.find((item) => item.requestId === 1049);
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
    await expect(service.updateWaybill(sheet!.id, { odometerEnd: 200 }, prav),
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
