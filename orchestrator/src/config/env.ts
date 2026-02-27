import dotenv from "dotenv";
import { resolve } from "path";

// Load .env from docker/ directory when running locally
dotenv.config({ path: resolve(process.cwd(), "../docker/.env") });
dotenv.config(); // Also check local .env

export const config = {
  // Server
  port: parseInt(process.env.PORT || "3100"),
  nodeEnv: process.env.NODE_ENV || "development",

  // Chatwoot
  chatwoot: {
    baseUrl: process.env.CHATWOOT_BASE_URL || "http://localhost:3000",
    apiToken: process.env.CHATWOOT_API_TOKEN || "",
    accountId: process.env.CHATWOOT_ACCOUNT_ID || "1",
    webhookSecret: process.env.CHATWOOT_WEBHOOK_SECRET || "",
  },

  // PostgreSQL
  postgres: {
    host: process.env.POSTGRES_HOST || "localhost",
    port: parseInt(process.env.POSTGRES_PORT || "5432"),
    database: process.env.POSTGRES_DATABASE || "chatwoot",
    username: process.env.POSTGRES_USERNAME || "postgres",
    password: process.env.POSTGRES_PASSWORD || "",
  },

  // Redis
  redis: {
    url: process.env.REDIS_URL || "redis://localhost:6379",
    password: process.env.REDIS_PASSWORD || "",
  },

  // Ollama
  ollama: {
    baseUrl: process.env.OLLAMA_BASE_URL || "http://localhost:11434",
    chatModel: process.env.OLLAMA_CHAT_MODEL || "qwen3:8b",
    embedModel: process.env.OLLAMA_EMBED_MODEL || "nomic-embed-text",
  },

  // RAG
  rag: {
    similarityThreshold: parseFloat(process.env.RAG_SIMILARITY_THRESHOLD || "0.7"),
    topK: parseInt(process.env.RAG_TOP_K || "5"),
    chunkSize: parseInt(process.env.RAG_CHUNK_SIZE || "200"), // tokens
    chunkOverlap: parseInt(process.env.RAG_CHUNK_OVERLAP || "50"), // tokens
  },

  // Orchestrator API — token for protecting /api/tenants routes
  orchestratorApiToken: process.env.ORCHESTRATOR_API_TOKEN || "",
} as const;

export type Config = typeof config;
