import { defineConfig } from 'astro/config';
import solid from '@astrojs/solid-js';
import { ccmsTokens } from '@ccms/tokens/integration';
import { ccmsOverlay } from '@ccms/overlay/integration';

export default defineConfig({
  integrations: [ccmsTokens(), solid(), ccmsOverlay()],
});
