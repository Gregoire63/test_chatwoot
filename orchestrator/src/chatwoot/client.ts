import { config } from "../config/env.js";
import type {
  ChatwootContact,
  ChatwootConversation,
  ChatwootMessage,
} from "./types.js";
import { logger } from "../logger.js";

class ChatwootClient {
  private baseUrl: string;
  private token: string;
  private accountId: string;

  constructor() {
    this.baseUrl = config.chatwoot.baseUrl;
    this.token = config.chatwoot.apiToken;
    this.accountId = config.chatwoot.accountId;
  }

  private get headers(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      api_access_token: this.token,
    };
  }

  private url(path: string): string {
    return `${this.baseUrl}/api/v1/accounts/${this.accountId}${path}`;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<T> {
    const res = await fetch(this.url(path), {
      method,
      headers: this.headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const error = await res.text();
      throw new Error(
        `Chatwoot API ${method} ${path} failed (${res.status}): ${error}`
      );
    }

    return res.json() as Promise<T>;
  }

  // ── Contacts ────────────────────────────────────────────

  async upsertContact(data: {
    name: string;
    email?: string;
    phone?: string;
    identifier?: string;
    customAttributes?: Record<string, unknown>;
  }): Promise<ChatwootContact> {
    if (data.identifier) {
      try {
        const search = await this.searchContacts(data.identifier);
        if (search.length > 0) {
          return this.updateContact(search[0].id, data);
        }
      } catch {
        // Not found, create below
      }
    }

    return this.request<ChatwootContact>("POST", "/contacts", {
      name: data.name,
      email: data.email,
      phone_number: data.phone,
      identifier: data.identifier,
      custom_attributes: data.customAttributes,
    });
  }

  async searchContacts(query: string): Promise<ChatwootContact[]> {
    const res = await this.request<{ payload: ChatwootContact[] }>(
      "GET",
      `/contacts/search?q=${encodeURIComponent(query)}`
    );
    return res.payload;
  }

  async updateContact(
    contactId: number,
    data: {
      name?: string;
      email?: string;
      phone?: string;
      customAttributes?: Record<string, unknown>;
    }
  ): Promise<ChatwootContact> {
    return this.request<ChatwootContact>("PUT", `/contacts/${contactId}`, {
      name: data.name,
      email: data.email,
      phone_number: data.phone,
      custom_attributes: data.customAttributes,
    });
  }

  // ── Conversations ───────────────────────────────────────

  async createConversation(data: {
    contactId: number;
    inboxId: number;
    message?: string;
    status?: "open" | "pending";
    customAttributes?: Record<string, unknown>;
  }): Promise<ChatwootConversation> {
    return this.request<ChatwootConversation>("POST", "/conversations", {
      contact_id: data.contactId,
      inbox_id: data.inboxId,
      status: data.status || "open",
      message: data.message ? { content: data.message } : undefined,
      custom_attributes: data.customAttributes,
    });
  }

  async getConversation(
    conversationId: number
  ): Promise<ChatwootConversation> {
    return this.request<ChatwootConversation>(
      "GET",
      `/conversations/${conversationId}`
    );
  }

  async resolveConversation(conversationId: number): Promise<void> {
    await this.request(
      "POST",
      `/conversations/${conversationId}/toggle_status`,
      { status: "resolved" }
    );
  }

  // ── Messages ────────────────────────────────────────────

  async sendMessage(
    conversationId: number,
    content: string,
    options?: {
      messageType?: "outgoing" | "incoming";
      private?: boolean;
      contentType?: "text" | "input_select" | "cards";
      contentAttributes?: Record<string, unknown>;
    }
  ): Promise<ChatwootMessage> {
    return this.request<ChatwootMessage>(
      "POST",
      `/conversations/${conversationId}/messages`,
      {
        content,
        message_type: options?.messageType || "outgoing",
        private: options?.private || false,
        content_type: options?.contentType || "text",
        content_attributes: options?.contentAttributes,
      }
    );
  }

  async sendPrivateNote(
    conversationId: number,
    content: string
  ): Promise<ChatwootMessage> {
    return this.sendMessage(conversationId, content, { private: true });
  }

  async sendQuickReplies(
    conversationId: number,
    content: string,
    options: { title: string; value: string }[]
  ): Promise<ChatwootMessage> {
    return this.sendMessage(conversationId, content, {
      contentType: "input_select",
      contentAttributes: {
        items: options.map((opt) => ({
          title: opt.title,
          value: opt.value,
        })),
      },
    });
  }

  // ── Labels ──────────────────────────────────────────────

  async addLabel(conversationId: number, label: string): Promise<void> {
    const conv = await this.getConversation(conversationId);
    const currentLabels = conv.labels || [];
    await this.request(
      "POST",
      `/conversations/${conversationId}/labels`,
      { labels: [...currentLabels, label] }
    );
  }

  // ── Assignation ─────────────────────────────────────────

  async assignAgent(
    conversationId: number,
    agentId: number
  ): Promise<void> {
    await this.request(
      "POST",
      `/conversations/${conversationId}/assignments`,
      { assignee_id: agentId }
    );
  }

  async unassign(conversationId: number): Promise<void> {
    await this.request(
      "POST",
      `/conversations/${conversationId}/assignments`,
      { assignee_id: null }
    );
  }

  // ── Inboxes ─────────────────────────────────────────────

  async createInbox(data: {
    name: string;
    channel: { type: string; website_url?: string; welcome_title?: string; welcome_tagline?: string };
  }): Promise<{ id: number; name: string }> {
    return this.request("POST", "/inboxes", data);
  }

  async getInbox(inboxId: number): Promise<{ id: number; name: string }> {
    return this.request("GET", `/inboxes/${inboxId}`);
  }
}

export const chatwoot = new ChatwootClient();
