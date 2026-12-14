import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import {
  correlationIdMiddleware,
  createServiceLogger,
  GlobalExceptionFilter,
} from '@neira/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const logger = createServiceLogger('gateway-service');
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  app.setGlobalPrefix('api/v1', {
    exclude: ['health/live', 'health/ready', 'media/*path', 'assets/*path'],
  });
  app.enableCors({ origin: true, credentials: true });
  app.use(correlationIdMiddleware);
  app.useGlobalFilters(new GlobalExceptionFilter(logger));
  app.enableShutdownHooks();

  const port = Number(process.env.GATEWAY_PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  logger.info({ port }, 'Neira API Gateway & Media Proxy listening');
}

bootstrap().catch((err) => {
  console.error('Failed to start gateway-service', err);
  process.exit(1);
});
