import pg from "pg";

const { Pool } = pg;

function createPool() {
  const connectionString = process.env.DATABASE_URL;
  const sslEnabled = process.env.DATABASE_SSL === "true";
  const common = {
    max: Number(process.env.DB_POOL_MAX || 5),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: sslEnabled ? { rejectUnauthorized: false } : false,
  };

  if (connectionString) {
    return new Pool({ connectionString, ...common });
  }

  return new Pool({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || "postgres",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "postgres",
    ...common,
  });
}

export const pool = createPool();

pool.on("error", (error) => {
  console.error("Unexpected PostgreSQL pool error:", error.message);
});

export async function pingDatabase() {
  await pool.query("SELECT 1");
}
