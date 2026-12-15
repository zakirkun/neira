import { fail } from '@sveltejs/kit';
import { PERMISSIONS, hasPermission, type AdminPlaceRowDto } from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { AdminGatewayError, adminGatewayRequest } from '$lib/server/admin-api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  requirePermission(locals, PERMISSIONS.CURATION_PLACE_READ);
  const granted = new Set<string>(locals.access?.permissions ?? []);
  const canWrite = hasPermission(
    granted,
    PERMISSIONS.CURATION_PLACE_WRITE,
    locals.access?.admin.isSuperAdmin ?? false,
  );

  let places: AdminPlaceRowDto[] = [];
  let serviceError: string | null = null;

  try {
    places = await adminGatewayRequest<AdminPlaceRowDto[]>('/content/places', {
      adminToken: locals.adminToken,
      actorId: locals.access?.admin.id,
    });
  } catch (err) {
    serviceError = err instanceof AdminGatewayError ? err.message : 'Unable to fetch places';
  }

  return { places, canWrite, serviceError };
};

function parseCoordinate(raw: FormDataEntryValue | null, min: number, max: number, label: string): number | string {
  const str = String(raw ?? '').trim();
  if (!str) return `${label} is required.`;
  const num = Number(str);
  if (!Number.isFinite(num) || num < min || num > max) {
    return `${label} must be a valid number between ${min} and ${max}.`;
  }
  return num;
}

export const actions: Actions = {
  createPlace: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.CURATION_PLACE_WRITE);
    const fd = await request.formData();

    const latitude = parseCoordinate(fd.get('latitude'), -90, 90, 'Latitude');
    if (typeof latitude === 'string') return fail(400, { error: latitude });
    const longitude = parseCoordinate(fd.get('longitude'), -180, 180, 'Longitude');
    if (typeof longitude === 'string') return fail(400, { error: longitude });

    try {
      const created = await adminGatewayRequest<AdminPlaceRowDto>('/content/places', {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: {
          name: String(fd.get('name') ?? '').trim(),
          region: String(fd.get('region') ?? 'Banda Neira, Maluku').trim(),
          category: String(fd.get('category') ?? 'HERITAGE').trim(),
          description: String(fd.get('description') ?? '').trim() || undefined,
          coverUrl: String(fd.get('coverUrl') ?? '').trim() || undefined,
          latitude,
          longitude,
          isVerified: fd.get('isVerified') === 'on',
          isFeatured: fd.get('isFeatured') === 'on',
        },
      });
      return { success: true, message: `Added verified place "${created.name}".` };
    } catch (err) {
      return fail(err instanceof AdminGatewayError ? err.status : 502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed creating place',
      });
    }
  },

  updatePlace: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.CURATION_PLACE_WRITE);
    const fd = await request.formData();
    const id = String(fd.get('placeId') ?? '').trim();

    const latitude = parseCoordinate(fd.get('latitude'), -90, 90, 'Latitude');
    if (typeof latitude === 'string') return fail(400, { error: latitude });
    const longitude = parseCoordinate(fd.get('longitude'), -180, 180, 'Longitude');
    if (typeof longitude === 'string') return fail(400, { error: longitude });

    try {
      const updated = await adminGatewayRequest<AdminPlaceRowDto>(
        `/content/places/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          adminToken: locals.adminToken,
          actorId: locals.access?.admin.id,
          body: {
            name: String(fd.get('name') ?? '').trim(),
            region: String(fd.get('region') ?? '').trim(),
            category: String(fd.get('category') ?? 'HERITAGE').trim(),
            description: String(fd.get('description') ?? '').trim() || undefined,
            coverUrl: String(fd.get('coverUrl') ?? '').trim() || undefined,
            latitude,
            longitude,
            isVerified: fd.get('isVerified') === 'on',
            isFeatured: fd.get('isFeatured') === 'on',
          },
        },
      );
      return { success: true, message: `Updated place "${updated.name}".` };
    } catch (err) {
      return fail(err instanceof AdminGatewayError ? err.status : 502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed updating place',
      });
    }
  },

  toggleFeatured: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.CURATION_PLACE_WRITE);
    const fd = await request.formData();
    const id = String(fd.get('placeId') ?? '').trim();
    const isFeatured = fd.get('isFeatured') === 'true';

    try {
      await adminGatewayRequest(`/content/places/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: { isFeatured },
      });
      return { success: true, message: 'Updated featured place status.' };
    } catch (err) {
      return fail(502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed updating place',
      });
    }
  },

  deletePlace: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.CURATION_PLACE_WRITE);
    const fd = await request.formData();
    const id = String(fd.get('placeId') ?? '').trim();

    try {
      await adminGatewayRequest(`/content/places/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      });
      return { success: true, message: 'Place deleted.' };
    } catch (err) {
      return fail(502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed deleting place',
      });
    }
  },
};
