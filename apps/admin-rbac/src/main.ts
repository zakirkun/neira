import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import {
  correlationIdMiddleware,
  createHttpLoggingMiddleware,
  createNestLoggerAdapter,
  createServiceLogger,
  GlobalExceptionFilter,
  loadRootEnv,
  resolveInternalServiceKey,
  resolveRequiredSecret,
} from '@neira/common';
import { AppModule } from './app.module';

loadRootEnv();

async function bootstrap() {
  if (process.env.NODE_ENV === 'production') {
    resolveRequiredSecret(['ADMIN_DATABASE_URL'], { minLength: 16, label: 'ADMIN_DATABASE_URL' });
    resolveRequiredSecret(['ADMIN_JWT_SECRET'], { label: 'ADMIN_JWT_SECRET' });
    resolveRequiredSecret(['RABBITMQ_URL'], { minLength: 12, label: 'RABBITMQ_URL' });
    resolveInternalServiceKey();
  }

  const logger = createServiceLogger('admin-rbac-service');
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(createNestLoggerAdapter(logger));
  app.flushLogs();

  app.use(correlationIdMiddleware);
  app.use(createHttpLoggingMiddleware(logger));
  app.useGlobalFilters(new GlobalExceptionFilter(logger));
  app.enableShutdownHooks();

  const port = Number(process.env.ADMIN_RBAC_PORT ?? 3002);
  await app.listen(port, '0.0.0.0');
  logger.info({ port }, 'Neira Admin RBAC & Moderation Service listening');
}

bootstrap().catch((err) => {
  createServiceLogger('admin-rbac-service').fatal({ err }, 'Failed to start admin-rbac-service');
  process.exit(1);
});
