import express from "express";
import { config } from "./config/env.js";
import { logger } from "./logger.js";
import { webhookRouter } from "./chatwoot/webhook.js";
import { healthRouter } from "./monitoring/health.js";

const app = express();

// ── Middleware ─────────────────────────────────────────────
// Capture raw body for HMAC signature verification
app.use(
  express.json({
    limit: "1mb",
    verify: (req, _res, buf) => {
      (req as any).rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, _res, next) => {
  logger.debug({ method: req.method, url: req.url }, "Request");
  next();
});

// ── Routes ────────────────────────────────────────────────
app.use("/webhooks", webhookRouter);
app.use("/api", healthRouter);

// Root
app.get("/", (_req, res) => {
  res.json({
    service: "sweb-orchestrator",
    version: "0.1.0",
    endpoints: {
      health: "/api/health",
      webhook: "/webhooks/chatwoot",
    },
  });
});

// ── Start ─────────────────────────────────────────────────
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

export default app;
