export interface ChatwootContact {
  id: number;
  name: string;
  email?: string;
  phone_number?: string;
  identifier?: string;
  custom_attributes?: Record<string, unknown>;
}

export interface ChatwootConversation {
  id: number;
  account_id: number;
  inbox_id: number;
  status: "open" | "resolved" | "pending";
  contact: ChatwootContact;
  messages: ChatwootMessage[];
  labels?: string[];
}

export interface ChatwootMessage {
  id: number;
  content: string;
  message_type: "incoming" | "outgoing" | "activity";
  content_type: "text" | "input_select" | "cards" | "form";
  private: boolean;
  sender?: {
    id: number;
    name: string;
    type: "contact" | "user";
  };
  conversation_id: number;
  account_id: number;
  created_at: number;
}

export interface WebhookPayload {
  event: string;
  id?: number;
  content?: string;
  message_type?: string;
  content_type?: string;
  private?: boolean;
  conversation?: ChatwootConversation;
  sender?: { id: number; name: string; type: string };
  account?: { id: number; name: string };
  inbox?: { id: number; name: string };
  contact?: ChatwootContact;
}

export type WebhookEvent =
  | "message_created"
  | "message_updated"
  | "conversation_created"
  | "conversation_status_changed"
  | "conversation_updated"
  | "contact_created"
  | "contact_updated"
  | "webwidget_triggered";
