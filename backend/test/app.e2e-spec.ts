import { Test, TestingModule } from '@nestjs/testing';
import { configureApi } from '../src/configure-api.js';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';

describe('Garage API (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApi(app);
    await app.init();
  });

  it('/api/health (GET)', () => {
    return request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect({ ok: true, service: 'tyaga-api' });
  });

  it('/api/garage (GET) requires a session', async () => {
    const anonymous = await request(app.getHttpServer()).get('/api/garage');
    expect(anonymous.status).toBe(401);

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ staffId: 'u-senior-dispatcher', password: 'tyaga-demo' });
    expect(login.status).toBe(201);
    const cookie = login.headers['set-cookie'];
    if (!cookie) throw new Error('Missing cookie');

    const response = await request(app.getHttpServer()).get('/api/garage').set('Cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.body.fleet).toHaveLength(9);
    expect(response.body.branches).toHaveLength(10);
  });

  it('/api/garage/export (GET)', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ staffId: 'u-senior-dispatcher', password: 'tyaga-demo' });
    const cookie = login.headers['set-cookie'];
    if (!cookie) throw new Error('Missing cookie');
    const response = await request(app.getHttpServer())
      .get('/api/garage/export')
      .set('Cookie', cookie)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(response.headers['content-disposition']).toMatch(/tyaga-\d{4}-\d{2}-\d{2}\.xlsx/);
    expect(response.body.subarray(0, 2).toString()).toBe('PK');
  });

  it('limits applicant data and rejects dispatcher actions', async () => {
    const client = request.agent(app.getHttpServer());
    await client
      .post('/api/auth/login')
      .send({ name: 'Пётр Кузнецов', password: 'tyaga-demo' })
      .expect(201)
      .expect('Cache-Control', 'no-store');
    const snapshot = await client.get('/api/garage').expect(200);
    expect(snapshot.body.drivers).toEqual([]);
    expect(snapshot.body.staff).toEqual([]);
    expect(snapshot.body.fleet[0].driver).toBe('');
    await client.get('/api/garage/export').expect(403);
    await client.post('/api/fleet/01/assign-driver').send({ driverId: 'd01' }).expect(403);
    await client.post('/api/requests/123/assign').send({ vehicleId: '01' }).expect(403);
    await client
      .post('/api/waybills')
      .send({
        requestId: 1,
        validFrom: '2027-01-01',
        validTo: '2027-01-02',
        odometerStart: 0,
      })
      .expect(403);
    await client.patch('/api/waybills/1').send({ odometerStart: 10 }).expect(403);
    await client.post('/api/auth/logout').expect(201);
    await client.post('/api/auth/logout').expect(201);
    await client.get('/api/garage').expect(401);
  });

  it('validates input and rejects cross-site writes', async () => {
    const client = request.agent(app.getHttpServer());
    const login = { staffId: 'u-dispatcher', password: 'tyaga-demo' };
    await client
      .post('/api/auth/login')
      .set('Sec-Fetch-Site', 'cross-site')
      .send(login)
      .expect(403);
    await client.post('/api/auth/login').type('form').send(login).expect(415);
    await client
      .post('/api/auth/login')
      .send({ ...login, role: 'transport_chief' })
      .expect(400);
    await client.post('/api/auth/login').send(login).expect(201);
    const vehicle = {
      name: 'Машина',
      plate: 'Т 123 ТТ',
      category: 'Самосвал',
      branchId: 'b-vlad',
      inspectionExpiresAt: '2028-04-01',
    };
    await client
      .post('/api/fleet')
      .send({ ...vehicle, fuel: true })
      .expect(400);
    await client
      .post('/api/fleet')
      .send({ ...vehicle, name: '   ' })
      .expect(400);
    await client
      .post('/api/fleet')
      .send({ ...vehicle, plate: '   ' })
      .expect(400);
  });

  it('edits vehicles without a driver and requires documents for real drivers', async () => {
    const client = request.agent(app.getHttpServer());
    await client
      .post('/api/auth/login')
      .send({ staffId: 'u-dispatcher', password: 'tyaga-demo' })
      .expect(201);
    const card = { plate: 'Т 122 ТТ', branchId: 'b-vlad', inspectionExpiresAt: '2029-01-01' };
    const vehicle = { ...card, name: 'Машина', category: 'Самосвал' };
    const created = await client.post('/api/fleet').send(vehicle).expect(201);
    const [first] = created.body.fleet;
    expect(first.driverId).toBe('d-unassigned');
    const changed = await client
      .patch('/api/fleet/' + first.id)
      .send({ ...card, expectedDriverId: first.driverId, plate: 'Т 124 ТТ' })
      .expect(200);
    expect(changed.body.fleet[0].plate).toBe('Т 124 ТТ');
    const withDriver = {
      ...vehicle,
      driverName: 'Новый водитель',
      licenseExpiresAt: '2029-02-01',
      medicalExamExpiresAt: '2029-03-01',
    };
    await client
      .post('/api/fleet')
      .send({ ...withDriver, driverId: 'd01' })
      .expect(400);
    const assigned = await client.post('/api/fleet').send(withDriver).expect(201);
    const [second] = assigned.body.fleet;
    expect(second.driver).toBe(withDriver.driverName);
    await client
      .patch('/api/fleet/' + second.id)
      .send({ ...card, expectedDriverId: first.driverId })
      .expect(409);
    await client
      .patch('/api/fleet/' + second.id)
      .send({ ...card, expectedDriverId: second.driverId })
      .expect(400);
  });

  it('rejects stale tabs without closing the active session', async () => {
    const client = request.agent(app.getHttpServer());
    await client
      .post('/api/auth/login')
      .send({ staffId: 'u-dispatcher', password: 'tyaga-demo' })
      .expect(201);
    await client.post('/api/fleet').set('X-Tyaga-Actor', 'u-admin').send({}).expect(401);
    await client.post('/api/auth/logout').set('X-Tyaga-Actor', 'u-admin').expect(401);
    await client
      .post('/api/auth/password')
      .send({ currentPassword: 'mistaken', nextPassword: 'new-password' })
      .expect(400);
    await client.get('/api/garage').set('X-Tyaga-Actor', 'u-dispatcher').expect(200);
    await client.post('/api/auth/logout').set('X-Tyaga-Actor', 'u-dispatcher').expect(201);
    await client.post('/api/auth/password').send({}).expect(401);
  });

  it('accepts a mechanic inspection for own equipment and protects the file', async () => {
    const client = request.agent(app.getHttpServer());
    await client
      .post('/api/auth/login')
      .send({ staffId: 'u-mechanic', password: 'tyaga-demo' })
      .expect(201);
    const pdf = Buffer.from('%PDF-1.4\n%%EOF');
    const attach = (id: string, data: Buffer, date = '2029-05-01') =>
      client
        .post('/api/fleet/' + id + '/inspection')
        .set('X-Tyaga-Actor', 'u-mechanic')
        .field('expiresAt', date)
        .attach('file', data, 'document.pdf');
    await attach('01', Buffer.from('bad file')).expect(400);
    await attach('01', pdf, '2029-02-29').expect(400);
    await attach('02', pdf).expect(403);
    const saved = await attach('01', pdf).expect(201);
    expect(saved.body.fleet[0].inspectionExpiresAt).toBe('2029-05-01');
    expect(saved.body.drivers).toEqual([]);
    const getFile = () => client.get('/api/fleet/01/inspection');
    const result = await getFile()
      .expect('Content-Type', /application\/pdf/)
      .expect(200);
    expect(result.body).toEqual(pdf);
    await client
      .post('/api/auth/login')
      .send({ staffId: 'u-dispatcher-prav', password: 'tyaga-demo' })
      .expect(201);
    await getFile().expect(403);
    await client
      .post('/api/auth/login')
      .send({ staffId: 'u-dispatcher', password: 'tyaga-demo' })
      .expect(201);
    await getFile().expect(200);
    await client
      .post('/api/fleet/01/inspection')
      .set('X-Tyaga-Actor', 'u-dispatcher')
      .field('expiresAt', '2029-05-01')
      .attach('file', pdf, 'file.pdf')
      .expect(403);
    await client
      .post('/api/auth/login')
      .send({ staffId: 'u-dept', password: 'tyaga-demo' })
      .expect(201);
    await getFile().expect(403);
    const snapshot = await client.get('/api/garage').expect(200);
    expect(snapshot.body.fleet[0].inspectionId).toBeUndefined();
  });

  it('checks time and distance input at the HTTP boundary', async () => {
    const client = request.agent(app.getHttpServer());
    await client
      .post('/api/auth/login')
      .send({ staffId: 'u-senior-dispatcher', password: 'tyaga-demo' })
      .expect(201);
    const data = {
      driverId: 'd-01',
      branchId: 'b-vlad',
      workDate: '2027-01-02',
      type: 'weekend',
      hours: 6,
    };
    await client
      .post('/api/timesheet')
      .send({ ...data, hours: 0 })
      .expect(400);
    await client
      .post('/api/timesheet')
      .send({ ...data, workDate: '2027-02-29' })
      .expect(400);
    await client.post('/api/timesheet').send(data).expect(201);
    await client.patch('/api/fleet/01/mileage').send({ mileage: -1 }).expect(400);
    await client
      .patch('/api/fleet/01/mileage')
      .send({ mileage: 150000, expectedMileage: null })
      .expect(200);
    await client
      .patch('/api/fleet/01/mileage')
      .send({ mileage: 140000, expectedMileage: null })
      .expect(409);
    await client
      .patch('/api/fleet/01/mileage')
      .send({ mileage: 150001, expectedMileage: 150000 })
      .expect(200);
  });

  it('rejects oversized and stale inspection replacements, keeping the previous document', async () => {
    const client = request.agent(app.getHttpServer());
    await client
      .post('/api/auth/login')
      .send({ staffId: 'u-mechanic', password: 'tyaga-demo' })
      .expect(201);
    const upload = (bytes: Buffer, expectedId: string) =>
      client
        .post('/api/fleet/01/inspection')
        .set('X-Tyaga-Actor', 'u-mechanic')
        .field('expectedInspectionId', expectedId)
        .field('expiresAt', '2029-01-01')
        .attach('file', bytes, 'fixture.png');
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    );
    const original = await upload(png, '').expect(201);
    const id = original.body.fleet[0].inspectionId;
    await upload(png, '').expect(409);
    await upload(Buffer.alloc(5 * 1024 * 1024 + 1), id).expect(413);
    await upload(Buffer.from('invalid'), id).expect(400);
    const unchanged = await client
      .get('/api/fleet/01/inspection')
      .expect('Content-Type', /image\/png/)
      .expect(200);
    expect(unchanged.body).toEqual(png);
    const limit = Buffer.alloc(5 * 1024 * 1024, 32);
    limit.write('%PDF-1.4\n');
    limit.write('%%EOF', limit.length - 5);
    await upload(limit, id).expect(201);
    const latest = await client.get('/api/fleet/01/inspection').expect('Content-Type', /application\/pdf/).expect(200);
    expect(latest.body.length).toBe(limit.length);
  });

  it('keeps address suggestions behind the session and supports manual fallback', async () => {
    vi.stubEnv('YANDEX_SUGGEST_API_KEY', '');
    try {
      const client = request.agent(app.getHttpServer());
      await client.get('/api/addresses?text=abc').expect(401);
      await client
        .post('/api/auth/login')
        .send({ staffId: 'u-mechanic', password: 'tyaga-demo' })
        .expect(201);
      await client
        .get('/api/addresses?text=abc')
        .expect(200)
        .expect({ available: false, addresses: [] });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  afterEach(async () => {
    await app.close();
  });
});
