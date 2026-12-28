import cors from "cors";
import express from "express";
import fs from "fs";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import RAPIER from "@dimforge/rapier3d-compat";
import { DEFAULT_SERVER_PORT, ROOM_NAME } from "@spd/shared";
import { DuelRoom } from "./rooms/DuelRoom.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function bootstrap(): Promise<void> {
  // Initialize Rapier3D WASM module once before accepting rooms
  await RAPIER.init();
  console.log("[physics] Rapier3D WASM initialized");

  const port = Number(process.env.PORT) || DEFAULT_SERVER_PORT;
  const host = process.env.HOST || "0.0.0.0";
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ ok: true, service: "street-parkour-duel-server", timestamp: Date.now() });
  });

  // In production single-URL deployments, serve the built Vite client from client/dist
  const clientDist = path.resolve(__dirname, "../../client/dist");
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get("/", (_req, res) => {
      res.sendFile(path.join(clientDist, "index.html"));
    });
    console.log(`[server] Serving built client from ${clientDist}`);
  }

  const httpServer = createServer(app);
  const gameServer = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
      pingInterval: 5000,
      pingMaxRetries: 3,
    }),
  });

  gameServer.define(ROOM_NAME, DuelRoom);

  await gameServer.listen(port, host);
  console.log(`[server] Street Parkour Duel listening on http://${host}:${port}`);
}

bootstrap().catch((err) => {
  console.error("[server] Fatal startup error:", err);
  process.exit(1);
});
