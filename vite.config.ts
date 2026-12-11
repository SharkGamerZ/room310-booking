import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { buildVersion, gitInfo, stampSha } from './scripts/lib/build-stamp.mjs';
import { buildClient } from './scripts/tv-pi/build-client.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const git = gitInfo(ROOT);

/** Publishes the Pi client (dist/tv-pi/client), then writes dist/version.json once every file is in place. */
function versionFile(): Plugin {
  let outDir = path.join(ROOT, 'dist');
  return {
    name: 'room310-version-file',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      // The Pi client code goes into dist/tv-pi first, so assetsHash covers it.
      buildClient({ root: ROOT, outDir });
      const version = buildVersion(git, outDir);
      writeFileSync(path.join(outDir, 'version.json'), `${JSON.stringify(version, null, 2)}\n`);
    }
  };
}

/** Dev server only: /tv and /tv2d serve their html (in production Cloudflare serves /tv and /tv2d from the files). */
function tvRoute(): Plugin {
  return {
    name: 'room310-tv-route',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/tv' || req.url?.startsWith('/tv?')) {
          req.url = req.url.replace(/^\/tv/, '/tv.html');
        } else if (req.url === '/tv2d' || req.url?.startsWith('/tv2d?')) {
          req.url = req.url.replace(/^\/tv2d/, '/tv2d.html');
        }
        next();
      });
    }
  };
}

export default defineConfig({
  plugins: [svelte(), versionFile(), tvRoute()],
  define: {
    __BUILD_SHA__: JSON.stringify(stampSha(git)),
    // The commit time, not the wall clock: rebuilding one commit gives the same files.
    __BUILD_TIME__: JSON.stringify(git.commitTime)
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // The 3D room chunk (three.js) is lazy and not loaded while SHOW_ROOM_3D is off.
    chunkSizeWarningLimit: 760,
    // Two pages: the booking app and the office display (/tv). Separate entries, so
    // the display's code never loads in the booking app. /tv2d is the light Canvas 2D display.
    rollupOptions: {
      input: {
        main: path.join(ROOT, 'index.html'),
        tv: path.join(ROOT, 'tv.html'),
        tv2d: path.join(ROOT, 'tv2d.html')
      }
    }
  },
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts', 'worker/**/*.test.ts'],
    environment: 'node'
  }
});
