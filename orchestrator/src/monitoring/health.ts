import { Router, type Request, type Response } from "express";
import { config } from "../config/env.js";
import { logger } from "../logger.js";

export const healthRouter = Router();

interface HealthStatus {
  status: "ok" | "degraded" | "down";
  version: string;
  uptime: number;
  checks: Record<string, { status: "ok" | "down"; latency_ms?: number; error?: string }>;
}

healthRouter.get("/health", async (_req: Request, res: Response) => {
  const start = Date.now();
  const checks: HealthStatus["checks"] = {};

  // Check Chatwoot
  try {
    const t = Date.now();
    const resp = await fetch(`${config.chatwoot.baseUrl}/auth/sign_in`, {
      signal: AbortSignal.timeout(5000),
    });
    checks.chatwoot = { status: resp.ok ? "ok" : "down", latency_ms: Date.now() - t };
  } catch (e) {
    checks.chatwoot = { status: "down", error: (e as Error).message };
  }

  // Check Ollama
  try {
    const t = Date.now();
    const resp = await fetch(`${config.ollama.baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });
    checks.ollama = { status: resp.ok ? "ok" : "down", latency_ms: Date.now() - t };
  } catch (e) {
    checks.ollama = { status: "down", error: (e as Error).message };
  }

  const allOk = Object.values(checks).every((c) => c.status === "ok");
  const anyDown = Object.values(checks).some((c) => c.status === "down");

  const health: HealthStatus = {
    status: allOk ? "ok" : anyDown ? "degraded" : "ok",
    version: "0.1.0",
    uptime: process.uptime(),
    checks,
  };

  res.status(allOk ? 200 : 503).json(health);
});
