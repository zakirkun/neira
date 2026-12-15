import { fail } from '@sveltejs/kit';
import {
  PERMISSIONS,
  hasPermission,
  type WhatsAppMessageLogDto,
  type WhatsAppSessionDto,
} from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { WhatsAppAdminApiError, whatsappAdminApi } from '$lib/server/whatsapp-api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  requirePermission(locals, PERMISSIONS.WHATSAPP_SESSION_READ);

  const auth = { adminToken: locals.adminToken, actorId: locals.access?.admin.id };
  const granted = new Set<string>(locals.access?.permissions ?? []);
  const isSuperAdmin = locals.access?.admin.isSuperAdmin ?? false;

  let sessions: WhatsAppSessionDto[] = [];
  let logs: WhatsAppMessageLogDto[] = [];
  let serviceOnline = true;
  let serviceError: string | null = null;

  try {
    [sessions, logs] = await Promise.all([
      whatsappAdminApi.listSessions(auth),
      whatsappAdminApi.listLogs(50, auth),
    ]);
  } catch (err) {
    serviceOnline = false;
    serviceError =
      err instanceof WhatsAppAdminApiError
        ? err.message
        : 'WhatsApp service is currently offline or unreachable through the API Gateway.';
  }

  return {
    sessions,
    logs,
    serviceOnline,
    serviceError,
    canManage: hasPermission(granted, PERMISSIONS.WHATSAPP_SESSION_MANAGE, isSuperAdmin),
    canSend: hasPermission(granted, PERMISSIONS.WHATSAPP_MESSAGE_SEND, isSuperAdmin),
  };
};

function handleActionError(err: unknown, fallback: string) {
  if (err instanceof WhatsAppAdminApiError) {
    return fail(err.status >= 400 && err.status < 600 ? err.status : 502, {
      error: err.message,
      code: err.code,
    });
  }
  return fail(500, {
    error: err instanceof Error ? err.message : fallback,
  });
}

export const actions: Actions = {
  createSession: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.WHATSAPP_SESSION_MANAGE);
    const formData = await request.formData();
    const id = String(formData.get('id') ?? '').trim();
    const label = String(formData.get('label') ?? '').trim();

    if (!id || !label) {
      return fail(400, { error: 'Both session ID and display label are required.' });
    }

    try {
      const created = await whatsappAdminApi.createSession(
        { id: id.toLowerCase(), label },
        { adminToken: locals.adminToken, actorId: locals.access?.admin.id },
      );
      return { success: true, message: `Session "${created.label}" (${created.id}) created.` };
    } catch (err) {
      return handleActionError(err, 'Failed to create WhatsApp session.');
    }
  },

  connect: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.WHATSAPP_SESSION_MANAGE);
    const formData = await request.formData();
    const sessionId = String(formData.get('sessionId') ?? '').trim();
    if (!sessionId) return fail(400, { error: 'Missing sessionId.' });

    try {
      const session = await whatsappAdminApi.connectSession(sessionId, {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      });
      return {
        success: true,
        message:
          session.status === 'QR_READY'
            ? `QR code ready for "${session.label}". Scan it from WhatsApp > Linked Devices.`
            : `Connection initiated for "${session.label}" (status: ${session.status}).`,
      };
    } catch (err) {
      return handleActionError(err, 'Failed to connect WhatsApp session.');
    }
  },

  disconnect: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.WHATSAPP_SESSION_MANAGE);
    const formData = await request.formData();
    const sessionId = String(formData.get('sessionId') ?? '').trim();
    if (!sessionId) return fail(400, { error: 'Missing sessionId.' });

    try {
      await whatsappAdminApi.disconnectSession(sessionId, {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      });
      return { success: true, message: `Session "${sessionId}" disconnected.` };
    } catch (err) {
      return handleActionError(err, 'Failed to disconnect WhatsApp session.');
    }
  },

  logout: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.WHATSAPP_SESSION_MANAGE);
    const formData = await request.formData();
    const sessionId = String(formData.get('sessionId') ?? '').trim();
    if (!sessionId) return fail(400, { error: 'Missing sessionId.' });

    try {
      await whatsappAdminApi.logoutSession(sessionId, {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      });
      return {
        success: true,
        message: `Session "${sessionId}" logged out and local Baileys credentials cleared.`,
      };
    } catch (err) {
      return handleActionError(err, 'Failed to logout WhatsApp session.');
    }
  },

  deleteSession: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.WHATSAPP_SESSION_MANAGE);
    const formData = await request.formData();
    const sessionId = String(formData.get('sessionId') ?? '').trim();
    if (!sessionId) return fail(400, { error: 'Missing sessionId.' });

    try {
      await whatsappAdminApi.deleteSession(sessionId, {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      });
      return { success: true, message: `Session "${sessionId}" deleted.` };
    } catch (err) {
      return handleActionError(err, 'Failed to delete WhatsApp session.');
    }
  },

  sendTestMessage: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.WHATSAPP_MESSAGE_SEND);
    const formData = await request.formData();
    const sessionId = String(formData.get('sessionId') ?? '').trim();
    const toPhone = String(formData.get('toPhone') ?? '').trim();
    const text = String(formData.get('text') ?? '').trim();

    if (!toPhone || !text) {
      return fail(400, { error: 'Recipient phone number and message body are required.' });
    }

    try {
      const log = await whatsappAdminApi.sendMessage(
        {
          sessionId: sessionId || undefined,
          toPhone,
          text,
          purpose: 'ADMIN_TEST',
        },
        {
          adminToken: locals.adminToken,
          actorId: locals.access?.admin.id,
        },
      );
      return {
        success: true,
        message: `Test message sent to ${log.toPhone} via session "${log.sessionId}".`,
      };
    } catch (err) {
      return handleActionError(err, 'Failed to send WhatsApp test message.');
    }
  },
};
