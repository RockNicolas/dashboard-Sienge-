import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // mesma PORT da API (.env da raiz): trocar a porta lá já ajusta o proxy
  const porta = loadEnv(mode, fileURLToPath(new URL('..', import.meta.url)), '').PORT || '3000';
  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: { '/api': `http://127.0.0.1:${porta}` },
    },
  };
});
