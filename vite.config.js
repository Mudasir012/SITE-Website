import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The official deployment lives at https://dcs.cuiatd.edu.pk/cite/, so assets
// must be prefixed with /cite/. Vercel serves the same build from the domain
// root, so it builds with '/'. Override with VITE_BASE_PATH if either moves.
const BASE_PATH =
  process.env.VITE_BASE_PATH || (process.env.VERCEL ? '/' : '/cite/');

// Automatically exposes every image inside public/Slideshow Images as virtual:slideshow-images.
function slideshowImagesPlugin() {
  const virtualId = 'virtual:slideshow-images';
  const resolvedId = '\0' + virtualId;
  const dir = path.resolve(process.cwd(), 'public', 'Slideshow Images');

  const getImages = () => {
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((file) => /\.(png|jpe?g|webp|avif|gif)$/i.test(file))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((file) => encodeURI(`${BASE_PATH}Slideshow Images/${file}`));
  };

  return {
    name: 'slideshow-images-plugin',
    resolveId(id) {
      if (id === virtualId) return resolvedId;
    },
    load(id) {
      if (id === resolvedId) {
        return `export default ${JSON.stringify(getImages())};`;
      }
    },
    // Preload whichever image the plugin actually puts first, so the LCP hint
    // always matches the rendered hero slide (the folder order can change).
    transformIndexHtml() {
      const [first] = getImages();
      if (!first) return [];
      const ext = first.split('.').pop().toLowerCase();
      const type = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`;
      return [
        {
          tag: 'link',
          attrs: { rel: 'preload', as: 'image', href: first, type, fetchpriority: 'high' },
          injectTo: 'head',
        },
      ];
    },
    configureServer(server) {
      server.watcher.add(dir);
      const reload = (filePath) => {
        if (filePath.startsWith(dir)) {
          const mod = server.moduleGraph.getModuleById(resolvedId);
          if (mod) server.moduleGraph.invalidateModule(mod);
          server.ws.send({ type: 'full-reload' });
        }
      };
      server.watcher.on('add', reload);
      server.watcher.on('unlink', reload);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    base: BASE_PATH,
    plugins: [react(), slideshowImagesPlugin()],
    server: {
      // Local API requests go to the Express backend. The dev server runs under
      // the same /cite/ base as the official host, so /cite/api is stripped
      // before proxying (the routers live at the root).
      proxy: {
        '/cite/api': {
          target: `http://localhost:${env.PORT || 3001}`,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/cite\/api/, ''),
        },
      },
    },
    // Supabase config is injected at build time from server-side env vars.
    // These are public-by-design values (anon key, not service role); RLS is
    // the real access boundary.
    define: {
      __SUPABASE_URL__: JSON.stringify(env.SUPABASE_URL || ''),
      __SUPABASE_ANON_KEY__: JSON.stringify(env.SUPABASE_ANON_KEY || ''),
    },
    build: {
      target: 'es2019',
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom'],
            'motion-vendor': ['framer-motion'],
          },
        },
      },
    },
  };
});
