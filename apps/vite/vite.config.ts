import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const ADVICE_FILE = fileURLToPath(new URL('../../api/advice.ts', import.meta.url));

/** Serves the repo-root api/advice.ts at /api/advice during `npm run dev` and `npm run preview`. */
function adviceApi(mode: string): Plugin {
  const env = loadEnv(mode, process.cwd(), '');
  if (env.ANTHROPIC_API_KEY) process.env.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;
  const mount = (use: (path: string, fn: (req: any, res: any) => void) => void, load: () => Promise<any>) => {
    use('/api/advice', async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const request = new Request('http://local/api/advice', {
          method: req.method,
          headers: { 'content-type': 'application/json', host: 'local', ...(req.headers.origin ? { origin: String(req.headers.origin).replace(/^https?:\/\/[^/]+/, 'http://local') } : {}) },
          body: req.method === 'POST' ? Buffer.concat(chunks).toString() : undefined,
        });
        const mod = await load();
        const response: Response = await mod.default(request);
        res.statusCode = response.status;
        res.setHeader('content-type', 'application/json');
        res.end(await response.text());
      } catch (e) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: String(e) }));
      }
    });
  };
  return {
    name: 'advice-api',
    configureServer(server) {
      mount(server.middlewares.use.bind(server.middlewares), () => server.ssrLoadModule(ADVICE_FILE));
    },
    configurePreviewServer(server) {
      mount(server.middlewares.use.bind(server.middlewares), () => import(ADVICE_FILE));
    },
  };
}

/** Emits precache.json (every built file) so the service worker can cache it all on install. */
function precacheList(): Plugin {
  return {
    name: 'precache-list',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).map((f) => `/${f}`);
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify(files) });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), adviceApi(mode), precacheList()],
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
}) as never);
