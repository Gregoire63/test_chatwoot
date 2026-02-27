import express, { type Request, type Response, type NextFunction } from "express";
import { config } from "./config/env.js";
import { logger } from "./logger.js";
import { runMigrations } from "./db/migrate.js";
import { webhookRouter } from "./chatwoot/webhook.js";
import { healthRouter } from "./monitoring/health.js";
import { tenantsRouter } from "./tenant/provisioning.js";

const app = express();

// ── Middleware ────────────────────────────────────────────────────────────────

// Capture le raw body pour la vérification HMAC des webhooks
app.use(
  express.json({
    limit: "1mb",
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true }));

// Logging des requêtes
app.use((req, _res, next) => {
  logger.debug({ method: req.method, url: req.url }, "Request");
  next();
});

// ── Auth middleware — protège /api/tenants ────────────────────────────────────

function requireApiToken(req: Request, res: Response, next: NextFunction): void {
  const token = req.headers.authorization?.replace("Bearer ", "").trim();
  const expected = config.orchestratorApiToken;

  if (!expected) {
    // Token non configuré → dev mode, accepter tout
    logger.warn("ORCHESTRATOR_API_TOKEN not set — accepting all requests (dev only)");
    next();
    return;
  }

  if (!token || token !== expected) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  next();
}

// ── Routes ────────────────────────────────────────────────────────────────────

app.use("/webhooks", webhookRouter);
app.use("/api", healthRouter);
app.use("/api/tenants", requireApiToken, tenantsRouter);

app.get("/", (_req, res) => {
  res.json({
    service: "sweb-orchestrator",
    version: "0.1.0",
    endpoints: {
      health: "/api/health",
      webhook: "/webhooks/chatwoot",
      tenants: "/api/tenants",
    },
  });
});

// ── Démarrage ─────────────────────────────────────────────────────────────────

async function main() {
  // Migrer la base avant d'accepter du trafic
  await runMigrations();

  app.listen(config.port, () => {
    logger.info(
      {
        port: config.port,
        env: config.nodeEnv,
        chatwoot: config.chatwoot.baseUrl,
        ollama: config.ollama.baseUrl,
      },
      `Sweb Orchestrator started on port ${config.port}`
    );
  });
}

main().catch((err) => {
  logger.error({ err }, "Fatal startup error");
  process.exit(1);
});

export default app;
