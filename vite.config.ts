import { defineConfig, loadEnv, type Connect } from 'vite';
import react from '@vitejs/plugin-react';
import { handleAuthActionRequest } from './api/_lib/authHandler';
import {
  extractTokenFromUrl,
  handleCreateCardRequest,
  handleGetCardRequest,
  handleRevokeCardRequest,
  handleSubmitCardRequest,
  jsonResponse,
} from './api/_lib/cardHandler';
import {
  createMemoryCardStore,
  isBlobStoreConfigured,
  resolveConfiguredCardStore,
  type CardStoreAdapter,
} from './api/_lib/cardStore';
import { handleAnalyzeHybridRequest } from './api/_lib/hybridRelay';
import { handleWebhookPushRequest } from './api/_lib/webhookRelay';

function attachApiMiddleware(
  middlewares: Connect.Server,
  resolveStore: () => CardStoreAdapter
) {
  middlewares.use(async (req, res, next) => {
    const reqUrl = req.url ?? '/';
    const isCardRoute = reqUrl.startsWith('/api/cards');
    const isAuthRoute = /^\/api\/auth\/([a-z-]+)\/?(\?.*)?$/i.test(reqUrl);
    const isWebhookRoute = /^\/api\/webhook-push\/?(\?.*)?$/.test(reqUrl);
    const isHybridRoute = /^\/api\/analyze-hybrid\/?(\?.*)?$/.test(reqUrl);
    if (!isCardRoute && !isAuthRoute && !isWebhookRoute && !isHybridRoute) {
      return next();
    }

    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const method = (req.method ?? 'GET').toUpperCase();
      const bodyBuffer = Buffer.concat(chunks);
      const origin = `http://${req.headers.host ?? '127.0.0.1'}`;
      const fullUrl = new URL(reqUrl, origin).toString();

      const headers = new Headers();
      for (const [key, val] of Object.entries(req.headers)) {
        if (typeof val === 'string') headers.set(key, val);
        else if (Array.isArray(val)) headers.set(key, val.join(', '));
      }

      const webReq = new Request(fullUrl, {
        method,
        headers,
        body: method === 'GET' || method === 'HEAD' || method === 'DELETE'
          ? undefined
          : bodyBuffer.length > 0
            ? bodyBuffer
            : undefined,
      });

      let webRes: Response;
      if (isAuthRoute) {
        const authMatch = reqUrl.match(/^\/api\/auth\/([a-z-]+)\/?/i);
        const action = authMatch?.[1]?.toLowerCase() ?? '';
        webRes = await handleAuthActionRequest(webReq, action);
      } else if (isWebhookRoute) {
        webRes =
          method === 'POST'
            ? await handleWebhookPushRequest(webReq)
            : jsonResponse({ error: 'Method not allowed' }, 405);
      } else if (isHybridRoute) {
        webRes =
          method === 'POST'
            ? await handleAnalyzeHybridRequest(webReq)
            : jsonResponse({ error: 'Method not allowed' }, 405);
      } else if (/^\/api\/cards\/?(\?.*)?$/.test(reqUrl)) {
        webRes =
          method === 'POST'
            ? await handleCreateCardRequest(webReq, resolveStore)
            : jsonResponse({ error: 'Method not allowed' }, 405);
      } else {
        const token = extractTokenFromUrl(fullUrl);
        if (method === 'GET') {
          webRes = await handleGetCardRequest(token, resolveStore);
        } else if (method === 'POST') {
          webRes = await handleSubmitCardRequest(webReq, token, resolveStore);
        } else if (method === 'DELETE') {
          webRes = await handleRevokeCardRequest(webReq, token, resolveStore);
        } else {
          webRes = jsonResponse({ error: 'Method not allowed' }, 405);
        }
      }

      res.statusCode = webRes.status;
      const setCookies = (
        webRes.headers as Headers & { getSetCookie?: () => string[] }
      ).getSetCookie?.();
      webRes.headers.forEach((value, key) => {
        if (key.toLowerCase() !== 'set-cookie') {
          res.setHeader(key, value);
        }
      });
      if (setCookies && setCookies.length > 0) {
        res.setHeader('Set-Cookie', setCookies);
      } else {
        const fallbackCookie = webRes.headers.get('set-cookie');
        if (fallbackCookie) {
          res.setHeader('Set-Cookie', fallbackCookie);
        }
      }
      res.end(await webRes.text());
    } catch (err) {
      console.error('[vite-api-middleware] error:', err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Local dev API middleware failure.' }));
    }
  });
}

function getLocalDevStore(): () => CardStoreAdapter {
  const memStore = createMemoryCardStore();
  return () => (isBlobStoreConfigured() ? resolveConfiguredCardStore() : memStore);
}

export default defineConfig(({ mode }) => {
  const localEnv = loadEnv(mode, process.cwd(), '');
  for (const [k, v] of Object.entries(localEnv)) {
    if (!process.env[k] && v) process.env[k] = v;
  }
  return {
    plugins: [
      react(),
      {
        name: 'briefready-api-dev',
        configureServer(server) {
          attachApiMiddleware(server.middlewares, getLocalDevStore());
        },
        configurePreviewServer(server) {
          attachApiMiddleware(server.middlewares, getLocalDevStore());
        },
      },
    ],
    test: {
      environment: 'node',
      include: ['tests/**/*.test.ts'],
    },
  };
});
