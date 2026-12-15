import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { createServiceLogger, loadRootEnv } from '@neira/common';
import { AppModule } from './app.module';

loadRootEnv();

async function bootstrap() {
  const logger = createServiceLogger('media-worker-service');
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
  app.enableShutdownHooks();
  logger.info('Neira Media Transcoding Worker started');
}

bootstrap().catch((err) => {
  console.error('Failed to start media-worker-service', err);
  process.exit(1);
});
