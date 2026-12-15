import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import {
  correlationIdMiddleware,
  createServiceLogger,
  GlobalExceptionFilter,
  loadRootEnv,
} from '@neira/common';
import { AppModule } from './app.module';

loadRootEnv();

async function bootstrap() {
  const logger = createServiceLogger('core-social-service');
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  app.use(correlationIdMiddleware);
  app.useGlobalFilters(new GlobalExceptionFilter(logger));
  app.enableShutdownHooks();

  const port = Number(process.env.CORE_SOCIAL_PORT ?? 3001);
  await app.listen(port, '0.0.0.0');
  logger.info({ port }, 'Neira Core Social & Auth Service listening');
}

bootstrap().catch((err) => {
  console.error('Failed to start core-social-service', err);
  process.exit(1);
});
