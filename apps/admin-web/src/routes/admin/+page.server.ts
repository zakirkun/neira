import { PERMISSIONS } from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  requirePermission(locals, PERMISSIONS.DASHBOARD_OVERVIEW_READ);
  return {
    phase: 'Phase 0 — Foundation & Infrastructure Ready',
    services: [
      { name: 'gateway-service', role: 'Public REST & Socket.IO Edge', port: 3000 },
      { name: 'core-social-service', role: 'Auth, Feed, Places, DM, Sounds', port: 3001 },
      { name: 'media-worker-service', role: 'FFmpeg CMAF/fMP4 HLS Transcoder', port: null },
      { name: 'admin-rbac-service', role: 'Dynamic RBAC, Moderation & Audit', port: 3002 },
      { name: 'whatsapp-service', role: 'Baileys Multi-Session WhatsApp OTP & API', port: 3003 },
    ],
  };
};
