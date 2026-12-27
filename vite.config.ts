import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

/**
 * Serves local 3D GLB models from `./local-assets/models` at `/models/*`
 * during `vite dev` and `vite preview` without bloating the `dist/` bundle.
 * In production, `/models/*` is served by the Cloudflare Worker R2 binding
 * (or directly via `VITE_MODEL_BASE_URL`).
 */
function serveLocalModelsPlugin(): Plugin {
  const modelsRoot = path.resolve(__dirname, 'local-assets', 'models');

  const attachMiddleware = (middlewares: {use: Function}) => {
    middlewares.use('/models', (req: any, res: any, next: () => void) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      const rawPath = (req.url || '').split('?')[0].replace(/^\/+/, '');
      const safeName = path.basename(rawPath);
      if (!safeName || !safeName.endsWith('.glb')) return next();

      const fullPath = path.join(modelsRoot, safeName);
      if (!fs.existsSync(fullPath)) return next();

      const stat = fs.statSync(fullPath);
      res.setHeader('Content-Type', 'model/gltf-binary');
      res.setHeader('Content-Length', stat.size);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (req.method === 'HEAD') {
        res.statusCode = 200;
        res.end();
        return;
      }
      fs.createReadStream(fullPath).pipe(res);
    });
  };

  return {
    name: 'prts-serve-local-models',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), serveLocalModelsPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            three: ['three'],
            leaflet: ['leaflet'],
          },
        },
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      proxy: {
        '/api': {
          target: 'http://localhost:8787',
          changeOrigin: true,
        },
      },
    },
  };
});
