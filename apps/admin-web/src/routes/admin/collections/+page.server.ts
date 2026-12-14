import { fail } from '@sveltejs/kit';
import {
  PERMISSIONS,
  hasPermission,
  type AdminCollectionRowDto,
  type AdminPlaceRowDto,
} from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { AdminGatewayError, adminGatewayRequest } from '$lib/server/admin-api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  requirePermission(locals, PERMISSIONS.CURATION_COLLECTION_READ);
  const granted = new Set<string>(locals.access?.permissions ?? []);
  const canWrite = hasPermission(
    granted,
    PERMISSIONS.CURATION_COLLECTION_WRITE,
    locals.access?.admin.isSuperAdmin ?? false,
  );

  let collections: AdminCollectionRowDto[] = [];
  let places: AdminPlaceRowDto[] = [];
  let serviceError: string | null = null;

  try {
    [collections, places] = await Promise.all([
      adminGatewayRequest<AdminCollectionRowDto[]>('/content/collections', {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      }),
      adminGatewayRequest<AdminPlaceRowDto[]>('/content/places', {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      }),
    ]);
  } catch (err) {
    serviceError = err instanceof AdminGatewayError ? err.message : 'Unable to load collections';
  }

  return { collections, places, canWrite, serviceError };
};

export const actions: Actions = {
  createCollection: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.CURATION_COLLECTION_WRITE);
    const fd = await request.formData();
    const placeIdRaw = String(fd.get('placeId') ?? '').trim();

    try {
      const created = await adminGatewayRequest<AdminCollectionRowDto>('/content/collections', {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: {
          title: String(fd.get('title') ?? '').trim(),
          subtitle: String(fd.get('subtitle') ?? '').trim() || undefined,
          regionTag: String(fd.get('regionTag') ?? 'Banda Neira').trim(),
          placeId: placeIdRaw || null,
          sortOrder: Number(fd.get('sortOrder') ?? 10),
          isFeatured: fd.get('isFeatured') === 'on',
        },
      });
      return { success: true, message: `Story collection "${created.title}" created.` };
    } catch (err) {
      return fail(502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed creating collection',
      });
    }
  },

  addVideo: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.CURATION_COLLECTION_WRITE);
    const fd = await request.formData();
    const collectionId = String(fd.get('collectionId') ?? '').trim();
    const videoId = String(fd.get('videoId') ?? '').trim();
    const sortOrder = Number(fd.get('sortOrder') ?? 0);

    try {
      await adminGatewayRequest(
        `/content/collections/${encodeURIComponent(collectionId)}/videos`,
        {
          method: 'POST',
          adminToken: locals.adminToken,
          actorId: locals.access?.admin.id,
          body: { videoId, sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0 },
        },
      );
      return { success: true, message: 'Video attached to curated story trail.' };
    } catch (err) {
      return fail(502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed adding video to collection',
      });
    }
  },

  deleteCollection: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.CURATION_COLLECTION_WRITE);
    const fd = await request.formData();
    const collectionId = String(fd.get('collectionId') ?? '').trim();

    try {
      await adminGatewayRequest(`/content/collections/${encodeURIComponent(collectionId)}`, {
        method: 'DELETE',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      });
      return { success: true, message: 'Collection deleted.' };
    } catch (err) {
      return fail(502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed deleting collection',
      });
    }
  },
};
