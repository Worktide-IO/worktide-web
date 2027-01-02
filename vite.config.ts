import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig(() => {
  // Dev-only server/proxy targets. These MUST NOT be hardcoded — the file ships
  // verbatim to every white-label instance (worktide, worktide-intewa, …), so a
  // hardcoded hostname turned it into a permanent per-instance diff (previously
  // masked with `git update-index --skip-worktree`, which silently breaks the
  // moment upstream touches the file). Derive the hosts from DDEV_SITENAME (the
  // ddev project name injected into the frontend container: "worktide" upstream,
  // "worktide-intewa" here), overridable via VITE_DEV_*. No override and no ddev
  // ⇒ the upstream "worktide" defaults, so the committed file just works.
  const site = process.env.DDEV_SITENAME || 'worktide';
  const webHost = process.env.VITE_DEV_WEB_HOST || `${site}-web.ddev.site`;
  const apiTarget = process.env.VITE_DEV_API_TARGET || `https://api.${site}.ddev.site`;

  return {
    // Stamp the build time into the bundle so lib/version.ts can report which
    // build is live (VITE_APP_VERSION / VITE_APP_COMMIT come in as env vars).
    define: {
      __APP_BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      // Allow the DDEV-router hostname (and any *.ddev.site sibling) to reach
      // Vite — modern Vite blocks unknown Host headers by default.
      allowedHosts: ['.ddev.site', 'localhost'],
      // HMR happens via the standard HTTPS port that ddev-router exposes.
      // Without this, the browser would try to connect WebSocket on :5173,
      // which is the CONTAINER port (not reachable from the host).
      hmr: {
        protocol: 'wss',
        host: webHost,
        clientPort: 443,
      },
      // Dev-only proxy: the Symfony backend sits at api.<sitename>.ddev.site with
      // a workspace-aware host routing and an mkcert-signed cert. Proxying
      // /v1/* dodges CORS in dev and lets fetch calls stay same-origin.
      // Production deploys point VITE_API_BASE straight at the real API host.
      proxy: {
        '/v1': {
          target: apiTarget,
          changeOrigin: true,
          secure: false,
        },
      },
    },
  };
});
