import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { createServiceLogger, loadRootEnv, resolveRequiredSecret } from '@neira/common';
import { AppModule } from './app.module';

loadRootEnv();

async function bootstrap() {
  if (process.env.NODE_ENV === 'production') {
    resolveRequiredSecret(['RABBITMQ_URL'], { minLength: 12, label: 'RABBITMQ_URL' });
    resolveRequiredSecret(['MINIO_ACCESS_KEY'], { minLength: 8, label: 'MINIO_ACCESS_KEY' });
    resolveRequiredSecret(['MINIO_SECRET_KEY'], { minLength: 8, label: 'MINIO_SECRET_KEY' });
  }

  const logger = createServiceLogger('media-worker-service');
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
  app.enableShutdownHooks();
  logger.info('Neira Media Transcoding Worker started');
}

bootstrap().catch((err) => {
  console.error('Failed to start media-worker-service', err);
  process.exit(1);
});
