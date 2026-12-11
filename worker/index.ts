import * as authTokenApi from '../functions/api/auth-token';
import * as inboxApi from '../functions/api/inbox';
import * as menfessApi from '../functions/api/menfess';
import * as privateLinksApi from '../functions/api/private-links';
import * as profileApi from '../functions/api/profile';
import * as roomsApi from '../functions/api/rooms';
import * as triggersApi from '../functions/api/triggers';
import * as internalUserSummary from '../functions/internal/user-summary';
import { getAccountsIssuerUrl } from '../functions/api/_auth';
import type { CloudflareEnv, PagesContext, PagesFunction } from '../functions/types';

type RouteHandlers = Partial<
  Record<'GET' | 'POST' | 'PATCH' | 'DELETE', PagesFunction>
>;

const API_ROUTES: Record<string, RouteHandlers> = {
  '/api/auth/token': {
    POST: authTokenApi.onRequestPost,
  },
  '/api/profile': {
    GET: profileApi.onRequestGet,
    PATCH: profileApi.onRequestPatch,
  },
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

const MAX_API_BODY_BYTES = 32768;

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

function isSameOriginMutationAllowed(request: Request, url: URL): boolean {
  const secFetchSite = request.headers.get('Sec-Fetch-Site')?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }

  const originHeader = request.headers.get('Origin')?.trim();
  if (originHeader) {
    try {
      const originUrl = new URL(originHeader);
      if (originUrl.hostname.toLowerCase() !== url.hostname.toLowerCase()) {
        return false;
      }
      if (url.protocol === 'https:' && originUrl.protocol !== 'https:') {
        return false;
      }
    } catch {
      return false;
    }
  }

  return true;
}

function isPrivateLinkPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return /^\/[qmcks]\/.+/.test(lower);
}

function isPwaControlAsset(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return (
    lower === '/sw.js' ||
    lower === '/registersw.js' ||
    lower === '/manifest.webmanifest' ||
    lower.startsWith('/workbox-')
  );
}

function buildContentSecurityPolicy(env: CloudflareEnv): string {
  const accountsOrigin = getAccountsIssuerUrl(env);
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' ${accountsOrigin} https://support.vz.gay https://challenges.cloudflare.com`,
    `frame-src ${accountsOrigin} https://challenges.cloudflare.com`,
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    `form-action 'self' ${accountsOrigin}`,
    "object-src 'none'",
  ].join('; ');
}

function withSecurityHeaders(
  response: Response,
  env: CloudflareEnv,
  url: URL,
  options?: { noIndex?: boolean; noCachePwa?: boolean; isHtmlDocument?: boolean }
): Response {
  const headers = new Headers(response.headers);
  if (!headers.has('X-Content-Type-Options')) {
    headers.set('X-Content-Type-Options', 'nosniff');
  }
  if (!headers.has('X-Frame-Options')) {
    headers.set('X-Frame-Options', 'DENY');
  }
  if (!headers.has('Referrer-Policy')) {
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
  if (!headers.has('Permissions-Policy')) {
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  }
  if (url.protocol === 'https:' && !headers.has('Strict-Transport-Security')) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (options?.isHtmlDocument && !headers.has('Content-Security-Policy')) {
    headers.set('Content-Security-Policy', buildContentSecurityPolicy(env));
  }
  if (options?.noIndex) {
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }
  if (options?.noCachePwa || options?.isHtmlDocument) {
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
    const url = new URL(request.url);
    const normalizedPath = url.pathname.replace(/\/+$/, '') || '/';

    // 0. Internal Read-Only Service Binding RPC for vzdashboard (myaccount.vz.gay)
    // Mounted before public host check because Service Bindings may use internal virtual hostnames
    // (e.g. https://internal.vz.gay/internal/v1/user-summary); strictly protected by constant-time X-VZ-Internal-Secret.
    if (normalizedPath === '/internal/v1/user-summary') {
      if (request.method.toUpperCase() !== 'GET') {
        return withSecurityHeaders(
          jsonError('METHOD_NOT_ALLOWED', 405, { Allow: 'GET' }),
          env,
          url
        );
      }
      const context: PagesContext = {
        request,
        env,
        params: {},
        next: async () => jsonError('NOT_FOUND', 404),
      };
      const internalResponse = await internalUserSummary.onRequestGet(context);
      return withSecurityHeaders(internalResponse, env, url);
    }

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

    // 1. Dynamic API endpoints (/api/*)
    if (normalizedPath.startsWith('/api/')) {
      const route = API_ROUTES[normalizedPath];
      if (!route) {
        return withSecurityHeaders(jsonError('NOT_FOUND', 404), env, url);
      }

      const method = request.method.toUpperCase();
      const handler = route[method as keyof RouteHandlers];
      if (!handler) {
        return withSecurityHeaders(
          jsonError('METHOD_NOT_ALLOWED', 405, {
            Allow: Object.keys(route).join(', '),
          }),
          env,
          url
        );
      }

      // Enforce Same-Origin CSRF guard & body size pre-check on all mutating API calls
      if (method === 'POST' || method === 'PATCH' || method === 'DELETE') {
        if (!isSameOriginMutationAllowed(request, url)) {
          return withSecurityHeaders(jsonError('FORBIDDEN_ORIGIN', 403), env, url);
        }
        const contentLength = Number(request.headers.get('Content-Length') || '0');
        if (Number.isFinite(contentLength) && contentLength > MAX_API_BODY_BYTES) {
          return withSecurityHeaders(jsonError('PAYLOAD_TOO_LARGE', 413), env, url);
        }
      }

      const context: PagesContext = {
        request,
        env,
        params: {},
        next: async () => jsonError('NOT_FOUND', 404),
      };

      const apiResponse = await handler(context);
      return withSecurityHeaders(apiResponse, env, url);
    }

    // 2. Static Assets & Single-Page Application fallback via Cloudflare Workers Assets binding
    if (env.ASSETS) {
      const method = request.method.toUpperCase();
      const isReadMethod = method === 'GET' || method === 'HEAD';

      // For SPA routes (including /auth/callback, /@username, /q/*, /m/*, /c/*, /k/*, /s, /inbox, /rooms/*, /cards, /changelog, /legal/*),
      // serve /index.html directly so Cloudflare Assets never issues a percent-encoding redirect (/@ -> /%40).
      if (isReadMethod && !isStaticAssetPath(normalizedPath)) {
        const spaRequest = new Request(new URL('/index.html', request.url), {
          method,
          headers: request.headers,
        });
        const spaResponse = await env.ASSETS.fetch(spaRequest);
        return withSecurityHeaders(spaResponse, env, url, {
          noIndex: isPrivateLinkPath(normalizedPath) || normalizedPath === '/auth/callback',
          isHtmlDocument: true,
        });
      }

      const assetResponse = await env.ASSETS.fetch(request);
      return withSecurityHeaders(assetResponse, env, url, {
        noCachePwa: isPwaControlAsset(normalizedPath),
        isHtmlDocument: normalizedPath === '/index.html',
      });
    }

    return new Response('Assets binding is not configured.', {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  },
};
