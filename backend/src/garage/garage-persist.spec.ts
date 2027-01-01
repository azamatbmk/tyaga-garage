import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TEST_FLEET, TEST_DRIVERS, TEST_WAYBILLS } from './test-fixtures.js';
import { afterEach, describe, expect, it } from 'vitest';
import { loadGarageState, type PersistedGarageState } from './garage-persist.js';

function writeFixture(path: string, state: PersistedGarageState) {
  writeFileSync(path, JSON.stringify(state));
}

describe('garage-persist', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('round-trips fleet and drivers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tyaga-garage-'));
    dirs.push(dir);
    const path = join(dir, 'garage.json');

    writeFixture(path, {
      fleet: [
        {
          id: '01',
          name: 'КАМАЗ',
          category: 'Самосвал',
          plate: 'А123АА15',
          driver: 'Иванов И.',
          initials: 'ИИ',
          driverId: 'd-1',
          branchId: 'b-vlad',
          status: 'ready',
          fuel: 80,
          hours: 1200,
          mileage: 50000,
          capacity: '10 т',
          inspectionExpiresAt: '2028-01-01',
        },
      ],
      jobs: [],
      requests: [],
      events: [],
      drivers: [
        {
          id: 'd-1',
          fullName: 'Иванов И.',
          initials: 'ИИ',
          licenseCategory: 'C',
          licenseSeries: '99',
          licenseNumber: '123456',
          licenseIssuedAt: '2020-01-01',
          licenseExpiresAt: '2028-01-01',
          medicalExamExpiresAt: '2028-01-01',
          snils: '000-000-000 00',
        },
      ],
      waybills: [],
      timesheet: [{
        id:'t1',branchId:'b-vlad',driverId:'d-1',month:'2026-12',workDate:'2026-12-01',
        type:'regular',hours:6,note:'',
      }],
      fuelings: [],
    });

    const loaded = loadGarageState(path);
    expect(loaded?.fleet).toHaveLength(1);
    expect(loaded?.fleet[0]?.mileage).toBe(50000);
    expect(loaded?.timesheet[0]).toMatchObject({branchId:'b-vlad',workDate:'2026-12-01',driverName:'Иванов И.'});
    expect(loaded?.fleet[0]?.plate).toBe('А123АА15');
    expect(loaded?.drivers[0]?.id).toBe('d-1');
    expect(JSON.parse(readFileSync(path, 'utf8')).fleet[0].name).toBe('КАМАЗ');
  });

  it('returns null for missing file', () => {
    expect(loadGarageState(join(tmpdir(), 'no-such-tyaga-garage.json'))).toBeNull();
  });

  it('rejects fleet without drivers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tyaga-garage-'));
    dirs.push(dir);
    const path = join(dir, 'garage.json');
    writeFixture(path, {
      fleet: [
        {
          id: '01',
          name: 'X',
          category: 'Самосвал',
          plate: 'А1',
          driver: 'A',
          initials: 'A',
          driverId: 'd-1',
          branchId: 'b-vlad',
          status: 'ready',
          fuel: 1,
          hours: 1,
          capacity: '1',
          inspectionExpiresAt: '2028-01-01',
        },
      ],
      jobs: [],
      requests: [],
      events: [],
      drivers: [],
      waybills: [],
      timesheet: [],
      fuelings: [],
    });
    expect(loadGarageState(path)).toBeNull();
  });

  it('imports a legacy snapshot without optional lists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tyaga-garage-'));
    dirs.push(dir);
    const path = join(dir, 'garage.json');
    writeFileSync(path, JSON.stringify({
      fleet: TEST_FLEET, drivers: TEST_DRIVERS, waybills: TEST_WAYBILLS,
    }));
    const loaded = loadGarageState(path);
    expect(loaded?.fleet.length).toBeGreaterThan(0);
    expect(loaded?.drivers.length).toBeGreaterThan(0);
    expect(loaded?.waybills.length).toBeGreaterThan(0);
  });

  it('rejects a vehicle with an unknown status', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tyaga-garage-'));
    dirs.push(dir);
    const path = join(dir, 'garage.json');
    writeFileSync(
      path,
      JSON.stringify({
        fleet: [
          {
            id: '01',
            name: 'X',
            category: 'Самосвал',
            plate: 'А1',
            driver: 'A',
            initials: 'A',
            driverId: 'd-1',
            branchId: 'b-vlad',
            status: 'flying',
            fuel: 1,
            hours: 1,
            capacity: '1',
            inspectionExpiresAt: '2028-01-01',
          },
        ],
        drivers: [
          {
            id: 'd-1',
            fullName: 'A',
            initials: 'A',
            licenseCategory: 'C',
            licenseSeries: '99',
            licenseNumber: '1',
            licenseIssuedAt: '2020-01-01',
            licenseExpiresAt: '2028-01-01',
            medicalExamExpiresAt: '2028-01-01',
            snils: '000-000-000 00',
          },
        ],
      }),
    );
    expect(loadGarageState(path)).toBeNull();
  });
});
