import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { SyncIoAdapter } from './realtime/redis-io.adapter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);

  app.set('trust proxy', 1); // behind Render's proxy: rate limits must see the real client IP
  app.use(helmet());
  const origins = config
    .get<string>('CORS_ORIGINS', '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins });

  const io = new SyncIoAdapter(app, origins);
  const redisUrl = config.get<string>('REDIS_URL', '');
  if (redisUrl) io.connectToRedis(redisUrl);
  app.useWebSocketAdapter(io);

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableShutdownHooks();

  const swagger = new DocumentBuilder()
    .setTitle('SyncBoard API')
    .setDescription(
      [
        'Real-time collaborative Kanban boards.',
        '',
        '**Try it:** `POST /auth/register`, copy the `accessToken`, press **Authorize**, then create a board.',
        '',
        '**Live updates:** connect to the `/sync` Socket.IO namespace with `auth: { token }`, emit `board:join`, and listen for `board:event`. See docs/realtime.md.',
        '',
        '**Edits are versioned:** send the `version` you last saw as `expectedVersion`. A 409 means someone changed it first, and the body has the current copy.',
      ].join('\n'),
    )
    .setVersion('0.1.0')
    .addBearerAuth()
    .addTag('auth')
    .addTag('boards', 'Boards, columns, cards, members and activity')
    .addTag('health')
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swagger), {
    swaggerOptions: { persistAuthorization: true },
  });

  await app.listen(config.getOrThrow<number>('PORT'));
}

bootstrap();
