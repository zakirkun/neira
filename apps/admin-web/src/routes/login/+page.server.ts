import { fail, redirect } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { AdminLoginResponseDto } from '@neira/contracts';
import {
  ADMIN_SESSION_COOKIE,
  AdminGatewayError,
  adminGatewayRequest,
} from '$lib/server/admin-api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  if (locals.access) {
    redirect(303, '/admin');
  }
  return {
    nextPath: url.searchParams.get('next') ?? '/admin',
    isDev: process.env.NODE_ENV === 'development',
  };
};

export const actions: Actions = {
  default: async ({ request, cookies, url }) => {
    const formData = await request.formData();
    const email = String(formData.get('email') ?? '').trim();
    const password = String(formData.get('password') ?? '');
    const nextPath = String(formData.get('nextPath') ?? '/admin');

    if (!email || !password) {
      return fail(400, { error: 'Email and password are required.', email });
    }

    try {
      const loginRes = await adminGatewayRequest<AdminLoginResponseDto>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });

      const isHttps =
        url.protocol === 'https:' ||
        request.headers.get('x-forwarded-proto') === 'https' ||
        env.ADMIN_COOKIE_SECURE === 'true';

      cookies.set(ADMIN_SESSION_COOKIE, loginRes.accessToken, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: isHttps,
        maxAge: loginRes.expiresInSec,
      });
    } catch (err) {
      if (err instanceof AdminGatewayError) {
        return fail(err.status >= 400 && err.status < 600 ? err.status : 502, {
          error: err.message,
          email,
        });
      }
      return fail(500, { error: 'Unable to sign in right now.', email });
    }

    const safeTarget = nextPath.startsWith('/admin') ? nextPath : '/admin';
    redirect(303, safeTarget);
  },
};
