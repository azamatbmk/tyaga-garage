import { configureApi } from './configure-api.js';
import { NestFactory } from '@nestjs/core';
import { loadEnv } from './load-env.js';
import { AppModule } from './app.module.js';

async function bootstrap() {
  loadEnv();
  const app = await NestFactory.create(AppModule);
  configureApi(app);
  await app.listen(process.env.PORT ?? 3001, process.env.HOST ?? '127.0.0.1');
}

await bootstrap();
