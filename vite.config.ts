import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

interface NodeFs {
  existsSync(path: string): boolean;
  statSync(path: string): { isFile(): boolean };
  createReadStream(path: string): { pipe(dest: unknown): void };
}

interface NodePath {
  resolve(...paths: string[]): string;
  join(...paths: string[]): string;
  basename(p: string): string;
}

interface NodeUrl {
  fileURLToPath(url: string): string;
}

/**
 * Serves public/models/*.glb directly from disk during dev so models added
 * while Vite is running never hit Vite's startup publicFiles cache or SPA HTML fallback.
 */
function servePublicModelsPlugin(): Plugin {
  return {
    name: 'serve-public-models',
    async configureServer(server) {
      const [fsMod, pathMod, urlMod] = await Promise.all([
        import(/* @vite-ignore */ 'node:' + 'fs') as Promise<NodeFs>,
        import(/* @vite-ignore */ 'node:' + 'path') as Promise<NodePath>,
        import(/* @vite-ignore */ 'node:' + 'url') as Promise<NodeUrl>,
      ]);

      const configDir = pathMod.resolve(urlMod.fileURLToPath(import.meta.url), '..');
      const modelsDir = pathMod.resolve(configDir, 'public', 'models');

      server.middlewares.use('/models', (req, res, next) => {
        const reqLike = req as unknown as { url?: string };
        const resLike = res as unknown as {
          statusCode: number;
          setHeader(name: string, value: string): void;
          end(body?: string): void;
        };

        const rawPath = (reqLike.url ?? '').split('?')[0] ?? '';
        if (!rawPath.toLowerCase().endsWith('.glb')) {
          return next();
        }

        let fileName: string;
        try {
          fileName = pathMod.basename(decodeURIComponent(rawPath));
        } catch {
          resLike.statusCode = 400;
          resLike.end('Invalid model URL');
          return;
        }

        const filePath = pathMod.join(modelsDir, fileName);
        if (!fsMod.existsSync(filePath) || !fsMod.statSync(filePath).isFile()) {
          resLike.statusCode = 404;
          resLike.end(`Model not found: ${fileName}`);
          return;
        }

        resLike.setHeader('Content-Type', 'model/gltf-binary');
        resLike.setHeader('Cache-Control', 'no-cache');
        fsMod.createReadStream(filePath).pipe(resLike);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), servePublicModelsPlugin()],
  server: {
    port: 5175,
    strictPort: true,
    watch: {
      ignored: ['**/public/models/**'],
    },
  },
  preview: {
    port: 5175,
    strictPort: true,
  },
});
