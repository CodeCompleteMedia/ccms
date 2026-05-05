import { defineConfig } from 'astro/config';
import solid from '@astrojs/solid-js';
import { ccmsTokens } from '@ccms/tokens/integration';

export default defineConfig({
  integrations: [ccmsTokens(), solid()],
  vite: {
    server: { fs: { allow: ['..', '../..', '../../..'] } },
  },
});
