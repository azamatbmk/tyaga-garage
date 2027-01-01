import { describe, expect, it } from 'vitest';
import { actorFromStaff } from './actor.js';
import { GarageService } from './garage.service.js';
import { DEMO_STAFF } from './seed.js';

const databaseUrl = process.env.GARAGE_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('garage postgres', () => {
  afterEach(() => vi.unstubAllEnvs());

  // Сценарий открывает пять отдельных подключений Prisma и проверяет повторные запуски.
  it(
    'preserves requests and password changes across restarts',
    { timeout: 30_000 },
    async ({ onTestFinished }) => {
      function testService() {
        const service = new GarageService();
        onTestFinished(() => service.close());
        return service;
      }

      vi.stubEnv('DATABASE_URL', databaseUrl);
      vi.stubEnv('GARAGE_PERSIST', '1');
      vi.stubEnv('GARAGE_DATA_PATH', 'nonexistent-test-fixture.json');
      const first = testService();
      await first.onModuleInit();
      const employee = DEMO_STAFF.find((item) => item.id === 'u-dept');
      if (!employee) throw new Error('Нет тестового сотрудника');
      const dept = actorFromStaff(employee);
      const stale = testService();
      await stale.onModuleInit();
      const created = await first.createRequest(
        {
          title: 'Проба котлована',
          location: 'ЖК Тест',
          category: 'Экскаватор-погрузчик',
          start: '13:00',
          end: '17:00',
          urgent: false,
        },
        dept,
      );
      expect(created.requests.some((item) => item.title === 'Проба котлована')).toBe(true);
      expect(created.branches.map((item) => item.id)).toContain('b-vlad');
      const entry = created.requests[0];
      if (!entry) throw new Error('Заявка не создана');
      await expect(
        stale.createRequest(
          {
            ...entry,
            title: 'Параллельная запись',
            start: '11:00',
            end: '12:00',
          },
          dept,
        ),
      ).rejects.toThrow(/Данные изменились/);
      expect(stale.getSnapshot(dept).requests[0]).toEqual(entry);
      await stale.close();
      const senior = DEMO_STAFF.find((s) => s.role === 'senior_dispatcher');
      const mechanic = DEMO_STAFF.find((s) => s.role === 'mechanic');
      if (!senior || !mechanic) throw new Error('Нет сотрудников');
      const pdf = Buffer.from('%PDF-1.4\n%%EOF');
      const original = await first.uploadInspection(
        '01',
        '2028-01-01',
        Buffer.from('%PDF-1.6\n%%EOF'),
        mechanic,
      );
      const originalId = original.fleet.find((v) => v.id === '01')?.inspectionId;
      if (!originalId) throw new Error('Не сохранился исходный документ');
      const replaced = await first.uploadInspection('01', '2029-01-01', pdf, mechanic, originalId);
      expect(replaced.fleet.find((v) => v.id === '01')?.inspectionId).not.toEqual(originalId);
      await expect(
        first.uploadInspection('01', '2028-02-01', pdf, mechanic, originalId),
      ).rejects.toThrow(/заменён/);
      await first.correctMileage('01', 45000, senior);
      const date = new Date(Date.UTC(2026, 0, first.getSnapshot(senior).timesheet.length + 1))
        .toISOString()
        .slice(0, 10);
      await first.addTimesheet(
        { workDate: date, type: 'regular', hours: 8, driverId: 'd-01', branchId: 'b-vlad' },
        senior,
      );
      await first.close();

      const second = testService();
      await second.onModuleInit();
      expect(second.getSnapshot(dept).requests[0]).toEqual(created.requests[0]);
      const chief = DEMO_STAFF.find((item) => item.role === 'transport_chief');
      if (!chief) throw new Error('Нет тестового администратора');
      const before = await second.openSession(dept.id, 'tyaga-demo');
      await second.resetStaffPassword(dept.id, 'changed-test-password', chief);
      expect(await second.actorBySession(before)).toBeNull();
      await expect(second.openSession(dept.id, 'tyaga-demo')).rejects.toThrow();
      await second.resetStaffPassword(dept.id, 'tyaga-demo', chief);
      await second.close();

      vi.stubEnv('NODE_ENV', 'production');
      const production = testService();
      await expect(production.onModuleInit()).rejects.toThrow(/демо-сотрудниками/);
      vi.stubEnv('NODE_ENV', 'test');
      const reopened = testService();
      await reopened.onModuleInit();
      expect(reopened.getSnapshot(dept).requests[0]).toEqual(entry);
      expect(Buffer.from((await reopened.downloadInspection('01', mechanic)).content)).toEqual(pdf);
      const park = reopened.getSnapshot(senior);
      expect(park.fleet.find((v) => v.id === '01')).toMatchObject({
        inspectionExpiresAt: '2029-01-01',
        mileage: 45000,
      });
      expect(park.timesheet[0]).toMatchObject({ workDate: date, branchId: 'b-vlad', hours: 8 });
      await reopened.close();
    },
  );
});
