import tailwindcss from '@tailwindcss/postcss';
import vinext from 'vinext';
import { defineConfig } from 'vite';

// Fill in from `npx wrangler d1 create shukatsu-note` before deploying.
const D1_DATABASE_ID = 'fc645920-959b-4eb3-adbd-a2207b72f83b';

const workerConfig = {
  name: 'shukatsu-note',
  workers_dev: true,
  preview_urls: false,
  main: 'vinext/server/fetch-handler',
  compatibility_flags: ['nodejs_compat'],
  d1_databases: [
    {
      binding: 'DB',
      database_name: 'shukatsu-note',
      database_id: D1_DATABASE_ID,
    },
  ],
  // Cloudflare Access application settings. ACCESS_AUD is the Application Audience (AUD) tag.
  vars: {
    ACCESS_TEAM_DOMAIN: 'okashun.cloudflareaccess.com',
    ACCESS_AUD: 'af0b7a00bf95dd8cbb92e10a5c95aba68da7c4f23ab79374b5c860f3138a2e35',
  },
};

export default defineConfig(async () => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= 'false';
  process.env.WRANGLER_LOG_PATH ??= '.wrangler/logs';
  process.env.MINIFLARE_REGISTRY_PATH ??= '.wrangler/registry';

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import('@cloudflare/vite-plugin');

  return {
    css: { postcss: { plugins: [tailwindcss()] } },
    plugins: [
      vinext(),
      cloudflare({
        viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
        config: workerConfig,
      }),
    ],
  };
});
