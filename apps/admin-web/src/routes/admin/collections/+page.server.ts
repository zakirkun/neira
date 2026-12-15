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

  const canReadPlaces = hasPermission(
    granted,
    PERMISSIONS.CURATION_PLACE_READ,
    locals.access?.admin.isSuperAdmin ?? false,
  );

  let collections: AdminCollectionRowDto[] = [];
  let places: AdminPlaceRowDto[] = [];
  let serviceError: string | null = null;

  try {
    const [collectionsRes, placesRes] = await Promise.all([
      adminGatewayRequest<AdminCollectionRowDto[]>('/content/collections', {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      }),
      canReadPlaces
        ? adminGatewayRequest<AdminPlaceRowDto[]>('/content/places', {
            adminToken: locals.adminToken,
            actorId: locals.access?.admin.id,
          }).catch(() => [] as AdminPlaceRowDto[])
        : Promise.resolve([] as AdminPlaceRowDto[]),
    ]);
    collections = collectionsRes;
    places = placesRes;
  } catch (err) {
    serviceError = err instanceof AdminGatewayError ? err.message : 'Unable to load collections';
  }

  return { collections, places, canWrite, serviceError };
};

function parseSortOrder(raw: FormDataEntryValue | null, fallback = 10): number | string {
  const str = String(raw ?? '').trim();
  if (!str) return fallback;
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0 || num > 9999) {
    return 'Sort order must be an integer between 0 and 9999.';
  }
  return Math.trunc(num);
}

export const actions: Actions = {
  createCollection: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.CURATION_COLLECTION_WRITE);
    const fd = await request.formData();
    const placeIdRaw = String(fd.get('placeId') ?? '').trim();
    const sortOrder = parseSortOrder(fd.get('sortOrder'), 10);
    if (typeof sortOrder === 'string') return fail(400, { error: sortOrder });

    try {
      const created = await adminGatewayRequest<AdminCollectionRowDto>('/content/collections', {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: {
          title: String(fd.get('title') ?? '').trim(),
          subtitle: String(fd.get('subtitle') ?? '').trim() || undefined,
          coverUrl: String(fd.get('coverUrl') ?? '').trim() || undefined,
          regionTag: String(fd.get('regionTag') ?? 'Banda Neira').trim(),
          placeId: placeIdRaw || null,
          sortOrder,
          isFeatured: fd.get('isFeatured') === 'on',
        },
      });
      return { success: true, message: `Story collection "${created.title}" created.` };
    } catch (err) {
      return fail(err instanceof AdminGatewayError ? err.status : 502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed creating collection',
      });
    }
  },

  updateCollection: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.CURATION_COLLECTION_WRITE);
    const fd = await request.formData();
    const collectionId = String(fd.get('collectionId') ?? '').trim();
    const placeIdRaw = String(fd.get('placeId') ?? '').trim();
    const sortOrder = parseSortOrder(fd.get('sortOrder'), 10);
    if (typeof sortOrder === 'string') return fail(400, { error: sortOrder });

    try {
      const updated = await adminGatewayRequest<AdminCollectionRowDto>(
        `/content/collections/${encodeURIComponent(collectionId)}`,
        {
          method: 'PATCH',
          adminToken: locals.adminToken,
          actorId: locals.access?.admin.id,
          body: {
            title: String(fd.get('title') ?? '').trim(),
            subtitle: String(fd.get('subtitle') ?? '').trim() || undefined,
            coverUrl: String(fd.get('coverUrl') ?? '').trim() || undefined,
            regionTag: String(fd.get('regionTag') ?? 'Banda Neira').trim(),
            placeId: placeIdRaw || null,
            sortOrder,
            isFeatured: fd.get('isFeatured') === 'on',
          },
        },
      );
      return { success: true, message: `Updated collection "${updated.title}".` };
    } catch (err) {
      return fail(err instanceof AdminGatewayError ? err.status : 502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed updating collection',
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
