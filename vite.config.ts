import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Local-only: serve api/game.ts from the Vite dev server when DHAYAM_DEV_API=1, so the app, the API and the
 * Firebase emulators run together without `vercel dev` (used by the e2e test). Never part of a build.
 */
function devApi(): Plugin {
  return {
    name: 'dhayam-dev-api',
    apply: 'serve',
    configureServer(server) {
      if (process.env.DHAYAM_DEV_API !== '1') return;
      // e2e "forced end": every seat plays itself (server bot logic) until the game finishes normally.
      // Emulators only — refuses to run without FIRESTORE_EMULATOR_HOST.
      server.middlewares.use('/__dev/fastforward', async (req, res) => {
        if (!process.env.FIRESTORE_EMULATOR_HOST) { res.statusCode = 403; return res.end('emulators only'); }
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const { code, uid } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const api = await server.ssrLoadModule('/api/game.ts');
        const logic = await server.ssrLoadModule('/server/logic.ts');
        let status = 'playing';
        for (let i = 0; i < 400 && status === 'playing'; i++) {
          status = await api.inTx(uid, true, async (ctx: any) => {
            const r = await ctx.repo.getRoom(code);
            if (!r || r.status !== 'playing') return r?.status ?? 'missing';
            for (let n = 0; n < 40 && r.status === 'playing'; n++) {
              for (const s of r.seats) if (s.kind === 'human') s.autoplay = true;
              r.nextAutoAt = 0;
              await logic.tick({ ...ctx, botDelayScale: 0 }, r);
            }
            r.updatedAt = ctx.now;
            ctx.repo.setRoom(r);
            return r.status;
          });
        }
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ status }));
      });
      server.middlewares.use('/api/game', async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const raw = Buffer.concat(chunks).toString('utf8');
        const mod = await server.ssrLoadModule('/api/game.ts');
        const vres: any = {
          statusCode: 200,
          setHeader: (k: string, v: string) => res.setHeader(k, v),
          status(code: number) { this.statusCode = code; return this; },
          json(body: unknown) {
            res.statusCode = this.statusCode;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(body));
            return this;
          },
        };
        const vreq: any = { method: req.method, headers: req.headers, body: raw ? JSON.parse(raw) : {} };
        await mod.default(vreq, vres);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devApi()],
  server: { port: 5180 },
  build: { chunkSizeWarningLimit: 700, rollupOptions: { output: { manualChunks: { firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'] } } } },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'server/**/*.test.ts'], testTimeout: 60000 },
} as any);
