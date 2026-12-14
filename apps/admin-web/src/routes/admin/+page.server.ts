import { PERMISSIONS, type AdminDashboardOverviewDto } from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { adminGatewayRequest } from '$lib/server/admin-api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  requirePermission(locals, PERMISSIONS.DASHBOARD_OVERVIEW_READ);

  let overview: AdminDashboardOverviewDto | null = null;
  let online = true;
  try {
    overview = await adminGatewayRequest<AdminDashboardOverviewDto>('/overview', {
      adminToken: locals.adminToken,
      actorId: locals.access?.admin.id,
    });
  } catch {
    online = false;
  }

  return {
    online,
    overview,
    services: [
      { name: 'gateway-service', role: 'Public REST, Socket.IO & Rate-Limited Media Proxy', port: 3000 },
      { name: 'core-social-service', role: 'Auth, 2FA/Passkeys, Feed, Places, DM, Sounds', port: 3001 },
      { name: 'admin-rbac-service', role: 'Dynamic RBAC, Moderation, Strikes & Audit', port: 3002 },
      { name: 'whatsapp-service', role: 'Baileys Multi-Session WhatsApp OTP & API', port: 3003 },
      { name: 'media-worker-service', role: 'FFmpeg CMAF/fMP4 HLS Transcoder', port: null },
    ],
  };
};
