import pg from "pg";
import { config } from "./config/env.js";
import { logger } from "./logger.js";

const pool = new pg.Pool({
  host: config.postgres.host,
  port: config.postgres.port,
  database: config.postgres.database,
  user: config.postgres.username,
  password: config.postgres.password,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on("error", (err) => {
  logger.error({ err }, "PostgreSQL pool error");
});

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  sql: string,
  params?: unknown[]
): Promise<pg.QueryResult<T>> {
  return pool.query<T>(sql, params);
}

export async function getClient(): Promise<pg.PoolClient> {
  return pool.connect();
}

export { pool };
