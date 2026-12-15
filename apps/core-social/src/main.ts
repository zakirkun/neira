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
    resolveRequiredSecret(['SOCIAL_DATABASE_URL'], { minLength: 16, label: 'SOCIAL_DATABASE_URL' });
    resolveRequiredSecret(['JWT_ACCESS_SECRET'], { label: 'JWT_ACCESS_SECRET' });
    resolveRequiredSecret(['OTP_SIGNING_SECRET'], { label: 'OTP_SIGNING_SECRET' });
    resolveRequiredSecret(['CAPTCHA_SIGNING_SECRET'], { label: 'CAPTCHA_SIGNING_SECRET' });
    resolveRequiredSecret(['TOTP_ENCRYPTION_KEY'], { label: 'TOTP_ENCRYPTION_KEY' });
    resolveRequiredSecret(['CONTACT_HASH_PEPPER'], { label: 'CONTACT_HASH_PEPPER' });
    resolveRequiredSecret(['MEDIA_PROXY_SIGNING_SECRET'], { label: 'MEDIA_PROXY_SIGNING_SECRET' });
    resolveRequiredSecret(['RABBITMQ_URL'], { minLength: 12, label: 'RABBITMQ_URL' });
    resolveRequiredSecret(['MINIO_ACCESS_KEY'], { minLength: 8, label: 'MINIO_ACCESS_KEY' });
    resolveRequiredSecret(['MINIO_SECRET_KEY'], { minLength: 8, label: 'MINIO_SECRET_KEY' });
    resolveInternalServiceKey();
  }

  const logger = createServiceLogger('core-social-service');
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(createNestLoggerAdapter(logger));
  app.flushLogs();

  app.use(correlationIdMiddleware);
  app.use(createHttpLoggingMiddleware(logger));
  app.useGlobalFilters(new GlobalExceptionFilter(logger));
  app.enableShutdownHooks();

  const port = Number(process.env.CORE_SOCIAL_PORT ?? 3001);
  await app.listen(port, '0.0.0.0');
  logger.info({ port }, 'Neira Core Social & Auth Service listening');
}

bootstrap().catch((err) => {
  createServiceLogger('core-social-service').fatal({ err }, 'Failed to start core-social-service');
  process.exit(1);
});
