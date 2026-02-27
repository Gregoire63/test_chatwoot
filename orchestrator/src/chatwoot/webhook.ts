import { Router, type Request, type Response } from "express";
import { verifyWebhookSignature, dispatchWebhookEvent } from "./handler.js";
import type { WebhookPayload } from "./types.js";
import { logger } from "../logger.js";

export const webhookRouter = Router();

webhookRouter.post("/chatwoot", async (req: Request, res: Response) => {
  try {
    // Verify HMAC signature
    const signature = req.headers["x-chatwoot-signature"] as string | undefined;
    const rawBody = (req as any).rawBody
      ? (req as any).rawBody
      : typeof req.body === "string"
        ? req.body
        : JSON.stringify(req.body);

    if (!verifyWebhookSignature(rawBody, signature || null)) {
      logger.warn("Invalid webhook signature");
      res.status(401).json({ error: "Invalid signature" });
      return;
    }

    // Parse payload (already parsed by express.json)
    const payload: WebhookPayload = req.body;

    // Respond immediately — process async
    res.status(200).json({ status: "received" });

    // Dispatch
    await dispatchWebhookEvent(payload);
  } catch (error) {
    logger.error({ error }, "Webhook processing error");
    if (!res.headersSent) {
      res.status(500).json({ error: "Internal server error" });
    }
  }
});
