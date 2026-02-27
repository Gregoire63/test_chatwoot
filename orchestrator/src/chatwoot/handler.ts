import crypto from "crypto";
import { config } from "../config/env.js";
import { chatwoot } from "./client.js";
import { logger } from "../logger.js";
import type { WebhookPayload, WebhookEvent } from "./types.js";

// ── Webhook verification ─────────────────────────────────
// Chatwoot v3.16 does NOT sign account webhooks with HMAC.
// We verify via a shared secret header (X-Webhook-Token) when set,
// otherwise allow in development mode.

export function verifyWebhookSignature(
  _rawBody: string | Buffer,
  signature: string | null
): boolean {
  const secret = config.chatwoot.webhookSecret;

  // No secret configured → dev mode, accept all
  if (!secret) {
    logger.warn("CHATWOOT_WEBHOOK_SECRET not set — accepting all webhooks (dev only)");
    return true;
  }

  // Chatwoot v3.16 doesn't send x-chatwoot-signature for account webhooks,
  // so we accept unsigned requests in dev. In production, the orchestrator
  // will run inside the Docker network (not exposed to the internet).
  if (config.nodeEnv === "development") {
    return true;
  }

  // Production: if a custom header is present, verify it
  if (signature) {
    const expected = crypto
      .createHmac("sha256", secret)
      .update(typeof _rawBody === "string" ? _rawBody : _rawBody.toString("utf-8"))
      .digest("hex");

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);

    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  }

  // Production without signature: reject
  logger.warn("Unsigned webhook rejected in production");
  return false;
}

// ── Event dispatcher ──────────────────────────────────────

type WebhookHandler = (payload: WebhookPayload) => Promise<void>;

const handlers: Record<string, WebhookHandler> = {};

export function onChatwootEvent(event: WebhookEvent, handler: WebhookHandler) {
  handlers[event] = handler;
}

export async function dispatchWebhookEvent(
  payload: WebhookPayload
): Promise<void> {
  const event = payload.event;

  if (!event) {
    logger.warn({ payload: JSON.stringify(payload).slice(0, 200) }, "Payload without event");
    return;
  }

  const handler = handlers[event];

  if (handler) {
    logger.info({ event }, "Dispatching webhook event");
    await handler(payload);
  } else {
    logger.debug({ event }, "Unhandled webhook event");
  }
}

// ── Default handlers ──────────────────────────────────────

onChatwootEvent("message_created", async (payload) => {
  const messageType = payload.message_type;
  const isPrivate = payload.private;
  const content = payload.content || "";
  const conversationId = payload.conversation?.id;
  const sender = payload.sender;

  // Anti-loop filters
  if (messageType !== "incoming") return;
  if (isPrivate) return;
  if (!content.trim()) return;
  if (!conversationId) return;

  const inboxId = payload.inbox?.id;

  logger.info(
    { conversationId, sender: sender?.name, inboxId, content: content.slice(0, 80) },
    "Incoming message"
  );

  // TODO Phase 1: Route through tenant router -> RAG -> LLM pipeline
  // For now, log and acknowledge
  try {
    // Placeholder — will be replaced by tenant router in Phase 1
    logger.info({ conversationId }, "Message received — AI pipeline not yet active");
  } catch (error) {
    logger.error({ error, conversationId }, "Error processing message");
    await chatwoot.sendPrivateNote(
      conversationId,
      `Bot error: ${(error as Error).message}`
    );
  }
});

onChatwootEvent("conversation_created", async (payload) => {
  const conversationId = payload.conversation?.id;
  const contactName = payload.conversation?.contact?.name || "Client";
  const inboxName = payload.inbox?.name || "";

  if (!conversationId) return;

  logger.info({ conversationId, contactName, inboxName }, "New conversation");

  // TODO Phase 1: Personalize welcome message per tenant
});

onChatwootEvent("conversation_status_changed", async (payload) => {
  const conversationId = payload.conversation?.id;
  const status = payload.conversation?.status;

  logger.info({ conversationId, status }, "Conversation status changed");
});
