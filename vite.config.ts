import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwind from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
export default defineConfig({ plugins: [vue(), tailwind(), viteSingleFile()], base: './', build: { target: 'es2022', assetsInlineLimit: 10000000, cssCodeSplit: false }, test: { include: ['tests/**/*.test.ts'] } } as any);
