import 'reflect-metadata';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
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
  if (process.env.NODE_ENV === 'production') {
    resolveRequiredSecret(['JWT_ACCESS_SECRET'], { label: 'JWT_ACCESS_SECRET' });
    resolveRequiredSecret(['GATEWAY_TOKEN_SECRET'], { label: 'GATEWAY_TOKEN_SECRET' });
    resolveRequiredSecret(['ADMIN_JWT_SECRET'], { label: 'ADMIN_JWT_SECRET' });
    resolveRequiredSecret(['ADMIN_INTERNAL_API_KEY'], { label: 'ADMIN_INTERNAL_API_KEY' });
    resolveRequiredSecret(['MEDIA_PROXY_SIGNING_SECRET'], { label: 'MEDIA_PROXY_SIGNING_SECRET' });
    resolveRequiredSecret(['MINIO_ACCESS_KEY'], { minLength: 8, label: 'MINIO_ACCESS_KEY' });
    resolveRequiredSecret(['MINIO_SECRET_KEY'], { minLength: 8, label: 'MINIO_SECRET_KEY' });
    resolveInternalServiceKey();
  }

  const logger = createServiceLogger('gateway-service');
  const app = await NestFactory.create(AppModule, { bufferLogs: true, bodyParser: false });
  app.useLogger(createNestLoggerAdapter(logger));
  app.flushLogs();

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
  app.use(createHttpLoggingMiddleware(logger));
  app.useGlobalFilters(new GlobalExceptionFilter(logger));
  app.enableShutdownHooks();

  const port = Number(process.env.GATEWAY_PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  logger.info({ port }, 'Neira API Gateway & Media Proxy listening');
}

bootstrap().catch((err) => {
  createServiceLogger('gateway-service').fatal({ err }, 'Failed to start gateway-service');
  process.exit(1);
});
