import crypto from "crypto";
import { config } from "../config/env.js";
import { chatwoot } from "./client.js";
import { logger } from "../logger.js";
import { resolveTenant } from "../tenant/router.js";
import { detectIntent } from "../ai/intent.js";
import { retrieveContext } from "../rag/retrieval.js";
import { chatCompletion } from "../ai/ollama.js";
import { buildSystemPrompt } from "../ai/prompts.js";
import type { WebhookPayload, WebhookEvent } from "./types.js";

// ── Webhook verification ──────────────────────────────────────────────────────

export function verifyWebhookSignature(
  _rawBody: string | Buffer,
  signature: string | null
): boolean {
  const secret = config.chatwoot.webhookSecret;

  if (!secret) {
    logger.warn("CHATWOOT_WEBHOOK_SECRET not set — accepting all webhooks (dev only)");
    return true;
  }

  if (config.nodeEnv === "development") {
    return true;
  }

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

  logger.warn("Unsigned webhook rejected in production");
  return false;
}

// ── Event dispatcher ──────────────────────────────────────────────────────────

type WebhookHandler = (payload: WebhookPayload) => Promise<void>;
const handlers: Record<string, WebhookHandler> = {};

export function onChatwootEvent(event: WebhookEvent, handler: WebhookHandler) {
  handlers[event] = handler;
}

export async function dispatchWebhookEvent(payload: WebhookPayload): Promise<void> {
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

// ── Handler : message_created — Pipeline IA complet ──────────────────────────

onChatwootEvent("message_created", async (payload) => {
  // Filtres anti-boucle : ignorer tout ce qui n'est pas un vrai message client
  if (payload.message_type !== "incoming") return;
  if (payload.private) return;

  const content = payload.content?.trim() ?? "";
  if (!content) return;

  const conversationId = payload.conversation?.id;
  if (!conversationId) return;

  const inboxId = payload.inbox?.id;
  if (!inboxId) return;

  logger.info(
    { conversationId, inboxId, sender: payload.sender?.name, content: content.slice(0, 80) },
    "Incoming message"
  );

  try {
    // 1. Identifier le tenant via l'inbox
    const tenant = await resolveTenant(inboxId);
    if (!tenant) {
      logger.warn({ inboxId }, "No tenant configured for this inbox — skipping");
      return;
    }
    if (!tenant.ai_enabled) {
      logger.debug({ slug: tenant.tenant_id }, "AI disabled for tenant — skipping");
      return;
    }

    // 2. Détecter l'intention
    const intent = detectIntent(content);
    logger.debug({ intent, conversationId }, "Intent detected");

    // 3. Escalade humaine explicite
    if (intent === "human_handoff") {
      await chatwoot.sendMessage(conversationId, tenant.escalation_message);
      await chatwoot.addLabel(conversationId, "escalade_humaine");
      logger.info({ conversationId, slug: tenant.tenant_id }, "Human handoff triggered");
      return;
    }

    // 4. Recherche RAG (contexte vectoriel du tenant)
    let ragContext = "";
    let ragCount = 0;
    let ragMaxSimilarity = 0;
    try {
      const ragResults = await retrieveContext(tenant.tenant_id, content);
      ragCount = ragResults.length;
      ragMaxSimilarity = ragResults[0]?.similarity ?? 0;
      ragContext = ragResults.map((r) => r.content).join("\n\n");
    } catch (ragErr) {
      logger.error({ ragErr, conversationId }, "RAG retrieval failed — continuing without context");
    }

    // 5. Si aucun contexte ET question générique → escalade gracieuse
    if (!ragContext && intent === "general") {
      await chatwoot.sendMessage(conversationId, tenant.escalation_message);
      await chatwoot.addLabel(conversationId, "hors_contexte");
      return;
    }

    // 6. Générer la réponse LLM
    const systemPrompt = buildSystemPrompt({
      businessName: tenant.business_name,
      language: tenant.language,
      escalationMessage: tenant.escalation_message,
      aiPersonality: tenant.ai_personality ?? undefined,
      ragContext: ragContext || "Aucune information spécifique trouvée.",
    });

    const aiResponse = await chatCompletion([
      { role: "system", content: systemPrompt },
      { role: "user", content },
    ]);

    // 7. Envoyer la réponse dans la conversation
    await chatwoot.sendMessage(conversationId, aiResponse);

    // 8. Note privée pour les agents (debug)
    await chatwoot.sendPrivateNote(
      conversationId,
      `[Bot] intent=${intent} | rag=${ragCount} chunks (max_sim=${ragMaxSimilarity.toFixed(2)}) | tenant=${tenant.tenant_id}`
    );

    logger.info(
      { conversationId, intent, ragCount, slug: tenant.tenant_id },
      "AI response sent"
    );
  } catch (err) {
    logger.error({ err, conversationId }, "Pipeline error");
    try {
      await chatwoot.sendPrivateNote(
        conversationId,
        `[Bot Error] ${(err as Error).message}`
      );
    } catch {
      // Ignorer les erreurs de note privée
    }
  }
});

// ── Handler : conversation_created — Message de bienvenue ────────────────────

onChatwootEvent("conversation_created", async (payload) => {
  const conversationId = payload.conversation?.id;
  const inboxId = payload.inbox?.id;

  if (!conversationId || !inboxId) return;

  logger.info(
    { conversationId, contact: payload.conversation?.contact?.name, inbox: payload.inbox?.name },
    "New conversation"
  );

  try {
    const tenant = await resolveTenant(inboxId);
    if (!tenant || !tenant.ai_enabled) return;

    const tenantExtended = tenant as typeof tenant & { welcome_msg?: string };
    if (tenantExtended.welcome_msg) {
      await chatwoot.sendMessage(conversationId, tenantExtended.welcome_msg);
      logger.info({ conversationId, slug: tenant.tenant_id }, "Welcome message sent");
    }
  } catch (err) {
    logger.error({ err, conversationId }, "Welcome message error");
  }
});

// ── Handler : conversation_status_changed ─────────────────────────────────────

onChatwootEvent("conversation_status_changed", async (payload) => {
  const conversationId = payload.conversation?.id;
  const status = payload.conversation?.status;
  logger.info({ conversationId, status }, "Conversation status changed");
});
