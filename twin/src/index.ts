// Worker entry. The Worker handles /api/*; the page itself is served by the assets binding (public/).
import { createModels, pricesFor } from "./adapters";
import { createApp } from "./app";
import type { AppEnv } from "./env";
import { verifyTurnstile } from "./turnstile";

const app = createApp({
  models: createModels,
  verifyTurnstile,
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  prices: pricesFor,
});

export default {
  fetch: (request: Request, env: AppEnv, ctx: ExecutionContext) => app.fetch(request, env, ctx),
} satisfies ExportedHandler<AppEnv>;
