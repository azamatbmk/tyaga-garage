import { describe, expect, it } from 'vitest';
import { actorFromStaff } from './actor.js';
import { GarageService } from './garage.service.js';
import { DEMO_STAFF } from './seed.js';

const databaseUrl = process.env.GARAGE_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('garage postgres', () => {
  it('seeds once and keeps a new request after reopen', async () => {
    process.env.DATABASE_URL = databaseUrl;
    const first = new GarageService();
    await first.onModuleInit();
    const dept = actorFromStaff(DEMO_STAFF.find((item) => item.id === 'u-dept')!);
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
    await first.close();

    const second = new GarageService();
    await second.onModuleInit();
    expect(second.getSnapshot().requests.some((item) => item.title === 'Проба котлована')).toBe(
      true,
    );
    await second.close();
  });
});
