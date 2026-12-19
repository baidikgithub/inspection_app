/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Node globals, typed locally (the project's tsconfig is browser-only).
const nodeEnv = (globalThis as { process?: { env: Record<string, string | undefined>; cwd(): string } }).process;

export default defineConfig(({ mode }) => {
  // On Vercel, a missing backend URL would silently ship an app that calls
  // localhost. Fail the build with a clear message instead.
  const env = loadEnv(mode, nodeEnv?.cwd() ?? '.', 'VITE_');
  if (nodeEnv?.env.VERCEL && mode === 'production' && !env.VITE_API_URL) {
    throw new Error('VITE_API_URL is not set. Add it in Vercel > Project > Settings > Environment Variables (your backend URL).');
  }

  return {
    plugins: [react()],
    server: { port: 5173 },
    test: {
      environment: 'node',
      setupFiles: ['./src/test/setup.ts'],
    },
  };
});
