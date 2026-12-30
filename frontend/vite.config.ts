import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CORE_CODEMIRROR_PACKAGES = [
  '/@codemirror/state/',
  '/@codemirror/view/',
  '/@codemirror/language/',
  '/@codemirror/commands/',
  '/@codemirror/lang-markdown/',
  '/style-mod/',
  '/w3c-keyname/',
  '/crelt/',
];

const LEZER_PACKAGES = [
  '/@lezer/common/',
  '/@lezer/highlight/',
  '/@lezer/lr/',
  '/@lezer/markdown/',
];

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (!normalized.includes('/node_modules/')) return undefined;

          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (normalized.includes('/node_modules/@dnd-kit/')) {
            return 'vendor-dnd';
          }
          if (normalized.includes('/node_modules/lucide-react/')) {
            return 'vendor-icons';
          }
          if (CORE_CODEMIRROR_PACKAGES.some((pkg) => normalized.includes(pkg))) {
            return 'vendor-codemirror';
          }
          if (LEZER_PACKAGES.some((pkg) => normalized.includes(pkg))) {
            return 'vendor-lezer';
          }
          return undefined;
        },
      },
    },
  },
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
});
