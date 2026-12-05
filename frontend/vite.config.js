import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const rootDirectory = fileURLToPath(new URL('../', import.meta.url));

export default defineConfig(({ mode }) => {
  const { APP_PORT = '8080' } = loadEnv(mode, rootDirectory, 'APP_PORT');

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': `http://127.0.0.1:${APP_PORT}`,
      },
    },
  };
});
