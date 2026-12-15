import { PERMISSIONS, type AdminDashboardOverviewDto } from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { adminGatewayRequest, fetchGatewayReadiness } from '$lib/server/admin-api';
import type { PageServerLoad } from './$types';

export type ServiceHealthState = 'UP' | 'DOWN' | 'DEGRADED' | 'WORKER';

export const load: PageServerLoad = async ({ locals }) => {
  requirePermission(locals, PERMISSIONS.DASHBOARD_OVERVIEW_READ);

  let overview: AdminDashboardOverviewDto | null = null;
  let online = true;

  const [overviewResult, readiness] = await Promise.all([
    adminGatewayRequest<AdminDashboardOverviewDto>('/overview', {
      adminToken: locals.adminToken,
      actorId: locals.access?.admin.id,
    }).catch(() => null),
    fetchGatewayReadiness(),
  ]);

  if (overviewResult) {
    overview = overviewResult;
  } else {
    online = false;
  }

  const checkStatus = (key: string): ServiceHealthState => {
    if (!readiness.gatewayReachable) return 'DOWN';
    return readiness.checks[key]?.status === 'up' ? 'UP' : 'DOWN';
  };

  return {
    online,
    overview,
    overallHealth: readiness.overallStatus,
    services: [
      {
        name: 'gateway-service',
        role: 'Public REST, Socket.IO & Rate-Limited Media Proxy',
        port: 3000,
        health: (readiness.gatewayReachable
          ? readiness.overallStatus === 'ok'
            ? 'UP'
            : 'DEGRADED'
          : 'DOWN') as ServiceHealthState,
      },
      {
        name: 'core-social-service',
        role: 'Auth, 2FA/Passkeys, Feed, Places, DM, Sounds',
        port: 3001,
        health: checkStatus('coreSocial'),
      },
      {
        name: 'admin-rbac-service',
        role: 'Dynamic RBAC, Moderation, Strikes & Audit',
        port: 3002,
        health: checkStatus('adminRbac'),
      },
      {
        name: 'whatsapp-service',
        role: 'Baileys Multi-Session WhatsApp OTP & API',
        port: 3003,
        health: checkStatus('whatsapp'),
      },
      {
        name: 'redis & minio-proxy',
        role: 'Session/Rate-Limit Cache & Private Object Storage',
        port: null,
        health: (readiness.gatewayReachable &&
        readiness.checks.redis?.status === 'up' &&
        readiness.checks.minio?.status === 'up'
          ? 'UP'
          : readiness.gatewayReachable &&
              (readiness.checks.redis?.status === 'up' || readiness.checks.minio?.status === 'up')
            ? 'DEGRADED'
            : 'DOWN') as ServiceHealthState,
      },
      {
        name: 'media-worker-service',
        role: 'FFmpeg CMAF/fMP4 HLS Transcoder (RabbitMQ Consumer)',
        port: null,
        health: (overview
          ? overview.failedTranscodeJobsCount > 0
            ? 'DEGRADED'
            : 'WORKER'
          : 'DOWN') as ServiceHealthState,
      },
    ],
  };
};
