import { defineConfig } from 'astro/config';
import aws from 'astro-sst';

// Phase 1 SSR site. Renders tenant content from DDB via @ccms/core/sources/dynamo.
// Auth bridge / overlay injection / token CSS injection ship in follow-up rounds.
export default defineConfig({
  output: 'server',
  adapter: aws(),
});
