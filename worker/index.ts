import * as inboxApi from '../functions/api/inbox';
import * as menfessApi from '../functions/api/menfess';
import * as privateLinksApi from '../functions/api/private-links';
import * as roomsApi from '../functions/api/rooms';
import * as triggersApi from '../functions/api/triggers';
import type { CloudflareEnv, PagesContext, PagesFunction } from '../functions/types';

type RouteHandlers = Partial<
  Record<'GET' | 'POST' | 'PATCH' | 'DELETE', PagesFunction>
>;

const API_ROUTES: Record<string, RouteHandlers> = {
  '/api/menfess': {
    GET: menfessApi.onRequestGet,
    POST: menfessApi.onRequestPost,
    PATCH: menfessApi.onRequestPatch,
  },
  '/api/inbox': {
    GET: inboxApi.onRequestGet,
    POST: inboxApi.onRequestPost,
    PATCH: inboxApi.onRequestPatch,
  },
  '/api/rooms': {
    GET: roomsApi.onRequestGet,
    POST: roomsApi.onRequestPost,
  },
  '/api/private-links': {
    GET: privateLinksApi.onRequestGet,
    POST: privateLinksApi.onRequestPost,
    PATCH: privateLinksApi.onRequestPatch,
    DELETE: privateLinksApi.onRequestDelete,
  },
  '/api/triggers': {
    GET: triggersApi.onRequestGet,
    POST: triggersApi.onRequestPost,
    PATCH: triggersApi.onRequestPatch,
    DELETE: triggersApi.onRequestDelete,
  },
};

function isAllowedHost(request: Request, env: CloudflareEnv): boolean {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const primaryDomain = (env.APP_DOMAIN || 'menfess.vz.gay').trim().toLowerCase();

  if (host === primaryDomain) {
    return true;
  }

  // Allow local wrangler dev preview only on loopback
  if (host === 'localhost' || host === '127.0.0.1') {
    return true;
  }

  return false;
}

function isPrivateLinkPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return /^\/[qmcks]\/.+/.test(lower);
}

function isPwaControlAsset(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return (
    lower === '/sw.js' ||
    lower === '/registerSW.js'.toLowerCase() ||
    lower === '/manifest.webmanifest' ||
    lower.startsWith('/workbox-')
  );
}

function withSecurityHeaders(
  response: Response,
  options?: { noIndex?: boolean; noCachePwa?: boolean }
): Response {
  const headers = new Headers(response.headers);
  if (!headers.has('X-Content-Type-Options')) {
    headers.set('X-Content-Type-Options', 'nosniff');
  }
  if (!headers.has('Referrer-Policy')) {
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
  if (!headers.has('Permissions-Policy')) {
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  }
  if (options?.noIndex) {
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }
  if (options?.noCachePwa) {
    headers.set('Cache-Control', 'no-cache, must-revalidate');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonError(error: string, status: number, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify({ ok: false, error }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(extraHeaders || {}),
    },
  });
}

function isStaticAssetPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();

  // /@username or /%40username can contain dots (e.g. /@john.doe) and must ALWAYS be treated as SPA routes
  if (lower.startsWith('/@') || lower.startsWith('/%40')) {
    return false;
  }

  // Known Vite build assets folder
  if (lower.startsWith('/assets/')) {
    return true;
  }

  const lastSegment = lower.slice(lower.lastIndexOf('/') + 1);
  if (!lastSegment) {
    return false;
  }

  // Match static file extensions (e.g. .js, .css, .svg, .png, .jpg, .ico, .txt, .xml, .json, .woff2, .webmanifest)
  return /\.[a-z0-9]{1,12}$/i.test(lastSegment);
}

export default {
  async fetch(request: Request, env: CloudflareEnv): Promise<Response> {
    // Strict domain guard: reject direct *.workers.dev / *.pages.dev / unauthorized hosts
    if (!isAllowedHost(request, env)) {
      return new Response('Not Found', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    const url = new URL(request.url);
    const normalizedPath = url.pathname.replace(/\/+$/, '') || '/';

    // 1. Dynamic API endpoints (/api/*)
    if (normalizedPath.startsWith('/api/')) {
      const route = API_ROUTES[normalizedPath];
      if (!route) {
        return jsonError('NOT_FOUND', 404);
      }

      const method = request.method.toUpperCase();
      const handler = route[method as keyof RouteHandlers];
      if (!handler) {
        return jsonError('METHOD_NOT_ALLOWED', 405, {
          Allow: Object.keys(route).join(', '),
        });
      }

      const context: PagesContext = {
        request,
        env,
        params: {},
        next: async () => jsonError('NOT_FOUND', 404),
      };

      const apiResponse = await handler(context);
      return withSecurityHeaders(apiResponse);
    }

    // 2. Static Assets & Single-Page Application fallback via Cloudflare Workers Assets binding
    if (env.ASSETS) {
      const method = request.method.toUpperCase();
      const isReadMethod = method === 'GET' || method === 'HEAD';

      // For SPA routes (including /@username, /q/*, /m/*, /c/*, /k/*, /s, /inbox, /rooms/*, /cards, /changelog, /legal/*),
      // serve /index.html directly so Cloudflare Assets never issues a percent-encoding redirect (/@ -> /%40).
      if (isReadMethod && !isStaticAssetPath(normalizedPath)) {
        const spaRequest = new Request(new URL('/index.html', request.url), {
          method,
          headers: request.headers,
        });
        const spaResponse = await env.ASSETS.fetch(spaRequest);
        return withSecurityHeaders(spaResponse, {
          noIndex: isPrivateLinkPath(normalizedPath),
        });
      }

      const assetResponse = await env.ASSETS.fetch(request);
      return withSecurityHeaders(assetResponse, {
        noCachePwa: isPwaControlAsset(normalizedPath),
      });
    }

    return new Response('Assets binding is not configured.', {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  },
};
