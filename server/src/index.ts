import dotenv from "dotenv";
dotenv.config();

import http from "http";
import mongoose from "mongoose";
import { app } from "./app";
import { connectDB } from "./config/db";
import { connectRedis } from "./config/redis";
import { ensureIndexes } from "./config/indexes";
import { validateEnv } from "./config/env";
import { initSockets } from "./sockets";

validateEnv();

// ── Start ───────────────────────────────────────────────────
const PORT = parseInt(process.env.PORT || "5000", 10);

async function main() {
  await connectDB();
  await connectRedis();
  await ensureIndexes();

  // Wrap Express in an HTTP server so socket.io can share the same port.
  const server = http.createServer(app);
  initSockets(server);

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`🚀 Server running on port ${PORT} (${process.env.NODE_ENV || "development"})`);
    console.log(`🔌 Socket.io live on the same port`);
  });

  // Graceful shutdown — Render sends SIGTERM on every deploy.
  const shutdown = (signal: string) => {
    console.log(`${signal} received, shutting down…`);
    server.close(async () => {
      await mongoose.connection.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
