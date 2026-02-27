export interface TenantDocument {
  id: string;
  tenant_id: string;
  source_type: "services" | "faq" | "bio" | "templates";
  source_id: string | null;
  content: string;
  metadata: Record<string, unknown>;
  embedding: number[];
  created_at: Date;
  updated_at: Date;
}

export interface RagResult {
  content: string;
  metadata: Record<string, unknown>;
  similarity: number;
  source_type: string;
}

export interface ChunkResult {
  content: string;
  metadata: Record<string, unknown>;
  token_count: number;
}
