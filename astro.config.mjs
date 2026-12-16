import { defineConfig } from 'astro/config';

const apiProxyTarget = process.env.PUBLIC_API_URL || 'http://localhost:8787';

export default defineConfig({
  output: 'static',
  vite: {
    build: {
      target: 'esnext',
    },
    server: {
      proxy: {
        '/api': apiProxyTarget,
        '/download': apiProxyTarget,
        '^/favicon(?:\\.ico)?$': apiProxyTarget,
      },
    },
  },
});
