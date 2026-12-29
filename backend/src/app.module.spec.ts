import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from './prisma/prisma.service';

// Boots the real module graph (guards, strategy, validation, gateway) with only the database replaced.
describe('App wiring', () => {
  let app: INestApplication;
  const prisma = { $connect: jest.fn(), $disconnect: jest.fn(), $queryRaw: jest.fn().mockResolvedValue([1]) };

  beforeAll(async () => {
    process.env.DATABASE_URL = 'postgresql://x:x@localhost:5432/x';
    process.env.JWT_SECRET = 'y'.repeat(40);
    // Imported late: ConfigModule validates the environment as soon as app.module is loaded.
    const { AppModule } = await import('./app.module');
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });
  afterAll(() => app.close());

  it('answers /health', async () => {
    await request(app.getHttpServer()).get('/health').expect(200, { status: 'ok', db: 'up' });
  });

  it('refuses board routes without a token', async () => {
    await request(app.getHttpServer()).get('/boards').expect(401);
    await request(app.getHttpServer()).post('/cards/11111111-1111-4111-8111-111111111111/move').send({}).expect(401);
  });

  it('validates input before touching the database', async () => {
    await request(app.getHttpServer()).post('/auth/register').send({ email: 'nope', name: '', password: '123' }).expect(400);
    await request(app.getHttpServer()).post('/auth/login').send({ email: 'a@b.co', password: 'x', extra: 1 }).expect(400);
  });

  it('rejects a forged token', async () => {
    await request(app.getHttpServer()).get('/boards').set('Authorization', 'Bearer abc.def.ghi').expect(401);
  });
});
