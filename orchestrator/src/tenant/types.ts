export interface TenantConfig {
  tenant_id: string;
  chatwoot_inbox_id: number;
  chatwoot_account_id: number;
  business_name: string;
  language: string;
  ai_enabled: boolean;
  ai_personality: string | null;
  escalation_message: string;
  widget_color: string;
  created_at: Date;
  updated_at: Date;
}

export interface CreateTenantRequest {
  tenant_id: string;
  business_name: string;
  language?: string;
  widget_color?: string;
  ai_personality?: string;
  data: {
    services?: unknown[];
    faq?: unknown[];
    profile?: Record<string, unknown>;
    templates?: unknown[];
  };
}

export interface CreateTenantResponse {
  tenant_id: string;
  chatwoot_inbox_id: number;
  widget_token: string;
  widget_script: string;
  rag_status: {
    vectors_created: number;
    ingestion_time_ms: number;
  };
}
