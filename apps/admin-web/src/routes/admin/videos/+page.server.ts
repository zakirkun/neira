import { fail } from '@sveltejs/kit';
import {
  PERMISSIONS,
  hasPermission,
  type AdminSoundRowDto,
  type AdminVideoRowDto,
} from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { AdminGatewayError, adminGatewayRequest } from '$lib/server/admin-api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  requirePermission(locals, PERMISSIONS.VIDEOS_CONTENT_READ);

  const q = url.searchParams.get('q') ?? '';
  const status = url.searchParams.get('status') ?? 'ALL';
  const granted = new Set<string>(locals.access?.permissions ?? []);
  const isSuper = locals.access?.admin.isSuperAdmin ?? false;

  let videos: AdminVideoRowDto[] = [];
  let sounds: AdminSoundRowDto[] = [];
  let serviceError: string | null = null;

  const videoQs = new URLSearchParams();
  if (q) videoQs.set('q', q);
  if (status && status !== 'ALL') videoQs.set('status', status);
  const videoQuery = videoQs.toString();

  try {
    [videos, sounds] = await Promise.all([
      adminGatewayRequest<AdminVideoRowDto[]>(
        `/content/videos${videoQuery ? `?${videoQuery}` : ''}`,
        { adminToken: locals.adminToken, actorId: locals.access?.admin.id },
      ),
      adminGatewayRequest<AdminSoundRowDto[]>(
        `/content/sounds${q ? `?q=${encodeURIComponent(q)}` : ''}`,
        { adminToken: locals.adminToken, actorId: locals.access?.admin.id },
      ),
    ]);
  } catch (err) {
    serviceError = err instanceof AdminGatewayError ? err.message : 'Unable to fetch videos/sounds';
  }

  return {
    videos,
    sounds,
    q,
    status,
    canShadow: hasPermission(granted, PERMISSIONS.VIDEOS_CONTENT_SHADOW_RESTRICT, isSuper),
    canRemove: hasPermission(granted, PERMISSIONS.VIDEOS_CONTENT_REMOVE, isSuper),
    canMuteSound: hasPermission(granted, PERMISSIONS.SOUNDS_AUDIO_MUTE, isSuper),
    serviceError,
  };
};

export const actions: Actions = {
  moderateVideo: async ({ request, locals }) => {
    const fd = await request.formData();
    const videoId = String(fd.get('videoId') ?? '').trim();
    const action = String(fd.get('action') ?? 'SHADOW_RESTRICT').trim();

    if (action === 'REMOVE' || action === 'RESTORE') {
      requirePermission(locals, PERMISSIONS.VIDEOS_CONTENT_REMOVE);
    } else {
      requirePermission(locals, PERMISSIONS.VIDEOS_CONTENT_SHADOW_RESTRICT);
    }

    try {
      await adminGatewayRequest(`/content/videos/${encodeURIComponent(videoId)}/moderate`, {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: { action },
      });
      return { success: true, message: `Video updated (${action}).` };
    } catch (err) {
      return fail(502, {
        error: err instanceof AdminGatewayError ? err.message : 'Video moderation failed',
      });
    }
  },

  toggleSoundMute: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.SOUNDS_AUDIO_MUTE);
    const fd = await request.formData();
    const soundId = String(fd.get('soundId') ?? '').trim();
    const muted = fd.get('muted') === 'true';

    try {
      await adminGatewayRequest(`/content/sounds/${encodeURIComponent(soundId)}/mute`, {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: { muted },
      });
      return { success: true, message: muted ? 'Sound muted globally.' : 'Sound unmuted.' };
    } catch (err) {
      return fail(502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed toggling sound mute',
      });
    }
  },
};
