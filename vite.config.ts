import { defineConfig } from 'vite';

// Production builds are served from https://<user>.github.io/midnight-unlimited/,
// so assets need that base path. Dev server stays at '/'.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/midnight-unlimited/' : '/',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules/@dimforge')) return 'rapier';
          return undefined;
        },
      },
    },
  },
}));
