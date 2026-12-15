import 'reflect-metadata';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { NestFactory } from '@nestjs/core';
import {
  correlationIdMiddleware,
  createServiceLogger,
  GlobalExceptionFilter,
  loadRootEnv,
} from '@neira/common';
import { AppModule } from './app.module';
import { securityHeadersMiddleware } from './common/security-headers.middleware';

loadRootEnv();

export function resolveAllowedCorsOrigins(): string[] | false {
  const configured = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (configured.length > 0) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    return false;
  }

  return ['http://localhost:8080', 'http://localhost:4000', 'http://127.0.0.1:8080', 'http://127.0.0.1:4000'];
}

async function bootstrap() {
  const logger = createServiceLogger('gateway-service');
  const app = await NestFactory.create(AppModule, { bufferLogs: true, bodyParser: false });

  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.set('trust proxy', 1);

  // Skip Express body parsing on streamed raw-video upload proxy (`GW-10`)
  // and raise JSON body limit to 2mb to match Nginx & /contacts/match payloads (`GW-16`)
  const jsonParser = express.json({ limit: '2mb' });
  const urlencodedParser = express.urlencoded({ extended: true, limit: '2mb' });
  expressApp.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/v1/media/upload/')) {
      next();
      return;
    }
    jsonParser(req, res, (err) => {
      if (err) {
        next(err);
        return;
      }
      urlencodedParser(req, res, next);
    });
  });

  app.setGlobalPrefix('api/v1', {
    exclude: ['health/live', 'health/ready', 'metrics', 'media/*path', 'assets/*path'],
  });
  app.enableCors({
    origin: resolveAllowedCorsOrigins(),
    credentials: true,
  });
  app.use(securityHeadersMiddleware);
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
