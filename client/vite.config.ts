import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // in development the game server runs separately, so forward the socket to it
  server: { port: 5173, proxy: { '/socket.io': { target: 'http://127.0.0.1:3001', ws: true } } },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
