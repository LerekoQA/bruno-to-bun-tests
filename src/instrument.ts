import * as Sentry from "@sentry/bun";

import packageDef from "~/package.json";

// Deployed containers set NODE_ENV=production (Dockerfile) and DA_ENVIRONMENT to the helmfile
// environment name. Local dev has neither, so Sentry stays a no-op locally.
const SENTRY_ENVIRONMENTS = ["staging", "preprod", "production"];
const environment = process.env.DA_ENVIRONMENT;

// Health checks (hit every 10s by the container HEALTHCHECK) plus docs/test routes are high-volume,
// low-value transactions. The span name at sampling time is "<METHOD> <pathname>" (bunServerIntegration).
const UNSAMPLED_PATHS = ["/public/alive", "/public/doc", "/public/ui", "/public/debug-sentry"];
// Full-rate tracing while Command is under UAT — restore the 0.1 production rate once it stabilises.
const baseSampleRate = 1.0;

if (process.env.NODE_ENV === "production" && environment !== undefined && SENTRY_ENVIRONMENTS.includes(environment)) {
  Sentry.init({
    dsn: "https://2b4ffb1f94f4f386408f9f9a1bbe88dd@o4509914500694016.ingest.de.sentry.io/4511700722319440",
    environment,
    release: packageDef.version,
    integrations: [Sentry.zodErrorsIntegration(), Sentry.extraErrorDataIntegration()],
    tracesSampler: ({ name }) => (UNSAMPLED_PATHS.some(path => name.includes(path)) ? 0 : baseSampleRate),
    // OTel's Hono auto-instrumentation doesn't reliably attach under Bun (known SDK/runtime limitation,
    // unaffected by import order or --preload); route-name tagging is done manually instead
    // (middleware/sentryRouteName.ts), so this warning is expected noise, not a real problem.
    disableInstrumentationWarnings: true,
  });
}
