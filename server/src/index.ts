import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import http from "http";
import mongoose from "mongoose";
import { connectDB } from "./config/db";
import { connectRedis } from "./config/redis";
import { validateEnv, corsOrigin, isProduction } from "./config/env";
import authRoutes from "./routes/auth";
import userRoutes from "./routes/users";
import memoryRoutes from "./routes/memories";
import albumRoutes from "./routes/albums";
import uploadRoutes from "./routes/upload";
import letterRoutes from "./routes/letters";
import openWhenRoutes from "./routes/open-when";
import voiceRoutes from "./routes/voice-notes";
import countdownRoutes from "./routes/countdowns";
import timelineRoutes from "./routes/timeline";
import dailyRoutes from "./routes/daily";
import memoryJarRoutes from "./routes/memory-jar";
import gratitudeRoutes from "./routes/gratitude";
import dreamsRoutes from "./routes/dreams";
import songsRoutes from "./routes/songs";
import moviesRoutes from "./routes/movies";
import mapRoutes from "./routes/map";
import journalRoutes from "./routes/journal";
import statsRoutes from "./routes/stats";
import locationRoutes from "./routes/location";
import notificationRoutes from "./routes/notifications";
import { initSockets } from "./sockets";

validateEnv();

const app = express();

// Render (and most PaaS) terminate TLS at a proxy — trust it so req.ip and
// rate limiting see the real client address.
app.set("trust proxy", 1);
app.disable("x-powered-by");

// ── Middleware ───────────────────────────────────────────────
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Brute-force protection on login/signup.
app.use(
  "/api/auth",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 50,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many attempts, please try again later." },
  })
);

// ── Routes ──────────────────────────────────────────────────
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/memories", memoryRoutes);
app.use("/api/albums", albumRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/letters", letterRoutes);
app.use("/api/open-when", openWhenRoutes);
app.use("/api/voice-notes", voiceRoutes);
app.use("/api/countdowns", countdownRoutes);
app.use("/api/timeline", timelineRoutes);
app.use("/api/daily", dailyRoutes);
app.use("/api/memory-jar", memoryJarRoutes);
app.use("/api/gratitude", gratitudeRoutes);
app.use("/api/dreams", dreamsRoutes);
app.use("/api/songs", songsRoutes);
app.use("/api/movies", moviesRoutes);
app.use("/api/map", mapRoutes);
app.use("/api/journal", journalRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/location", locationRoutes);
app.use("/api/notifications", notificationRoutes);

// ── Health check ────────────────────────────────────────────
app.get("/api/health", (_req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({
    status: dbUp ? "ok" : "degraded",
    database: dbUp ? "connected" : "disconnected",
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// ── 404 + error handlers ────────────────────────────────────
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use(
  (err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = err.status ?? 500;
    if (status >= 500) console.error("Unhandled error:", err);
    res.status(status).json({
      error: status >= 500 && isProduction ? "Internal server error" : err.message,
    });
  }
);

// ── Start ───────────────────────────────────────────────────
const PORT = parseInt(process.env.PORT || "5000", 10);

async function main() {
  await connectDB();
  await connectRedis();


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
