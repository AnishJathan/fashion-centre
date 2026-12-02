
import { defineConfig } from 'vite';
import { metrics, motion, palettes } from './mobile/src/design';
import { phoneCoverAspect } from './mobile/src/editorial';
import { visionRuntime } from './scripts/vision-runtime';

const apiTarget = new URL(process.env.API_PROXY_TARGET || 'http://127.0.0.1:8787');
const localApi = apiTarget.protocol === 'http:' &&
  ['127.0.0.1', 'localhost', '[::1]'].includes(apiTarget.hostname);

const variables = (values: Record<string, string | number>, unit = '') =>
  Object.entries(values)
    .map(([key, value]) => '--' + key + ':' + value + unit)
    .join(';');

const theme =
  ':root{' +
  variables(palettes.light) +
  ';' +
  variables(metrics, 'px') +
  ';' +
  variables(motion, 'ms') +
  ';--phoneCoverAspect:' +
  phoneCoverAspect +
  '}html[data-theme="dark"]{' +
  variables(palettes.dark) +
  '}';

export default defineConfig({
  optimizeDeps: {
    entries: ['index.html'],
  },

  plugins: [
    {
      name: 'shared-design',
      transformIndexHtml: () => [
        {
          tag: 'style',
          children: theme,
          injectTo: 'head-prepend',
        },
      ],
    },
    visionRuntime(),
  ],

  server: {
    fs: {
      deny: [
        '.env',
        '.env.*',
        '**/.dev.vars',
        '**/.dev.vars.*',
        '**/.wrangler/**',
        '**/backend/**',
        '*.{crt,pem}',
        '**/.git/**',
        '**/secrets.properties',
        '**/client_secret*.json',
      ],
    },

    host: '127.0.0.1',
    port: 5173,
    strictPort: true,

    allowedHosts: [
      'presidential-dropped-gone-soc.trycloudflare.com',
      'regulation-assignment-partnerships-visited.trycloudflare.com',
      'operation-mailman-programmer-chair.trycloudflare.com',
    ],

    watch: {
      ignored: [
        '**/mobile/android/**',
        '**/mobile/ios/**',
        '**/mobile/dist/**',
        '**/backend/**',
        '**/.wrangler/**',
        '**/test-results/**',
      ],
    },

    proxy: {
      '/api': {
        target: apiTarget.href,
        changeOrigin: true,
        configure(proxy) {
          if (!localApi) return;
          proxy.on('proxyReq', (outgoing, request) => {
            const { host, origin } = request.headers;
            // The local Worker sees the upstream port in the request URL.
            if (host && origin === 'http://' + host) {
              outgoing.setHeader('Origin', apiTarget.origin);
            }
          });
        },
      },
    },
  },

  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
});
