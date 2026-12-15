import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import {
  correlationIdMiddleware,
  createServiceLogger,
  GlobalExceptionFilter,
  loadRootEnv,
  resolveInternalServiceKey,
} from '@neira/common';
import { AppModule } from './app.module';

loadRootEnv();

async function bootstrap() {
  if (process.env.NODE_ENV === 'production') {
    resolveInternalServiceKey();
  }

  const logger = createServiceLogger('whatsapp-service');
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  app.use(correlationIdMiddleware);
  app.useGlobalFilters(new GlobalExceptionFilter(logger));
  app.enableShutdownHooks();

  const port = Number(process.env.WHATSAPP_SERVICE_PORT ?? 3003);
  await app.listen(port, '0.0.0.0');
  logger.info({ port }, 'Neira WhatsApp Baileys Service listening');
}

bootstrap().catch((err) => {
  console.error('Failed to start whatsapp-service', err);
  process.exit(1);
});
