import cors from "cors";
import express from "express";
import { createServer } from "http";
import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import RAPIER from "@dimforge/rapier3d-compat";
import { DEFAULT_SERVER_PORT, ROOM_NAME } from "@spd/shared";
import { DuelRoom } from "./rooms/DuelRoom.js";

async function bootstrap(): Promise<void> {
  // Initialize Rapier3D WASM module once before accepting rooms
  await RAPIER.init();
  console.log("[physics] Rapier3D WASM initialized");

  const port = Number(process.env.PORT) || DEFAULT_SERVER_PORT;
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ ok: true, service: "street-parkour-duel-server", timestamp: Date.now() });
  });

  const httpServer = createServer(app);
  const gameServer = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
      pingInterval: 5000,
      pingMaxRetries: 3,
    }),
  });

  gameServer.define(ROOM_NAME, DuelRoom);

  await gameServer.listen(port);
  console.log(`[server] Street Parkour Duel listening on ws://localhost:${port}`);
}

bootstrap().catch((err) => {
  console.error("[server] Fatal startup error:", err);
  process.exit(1);
});
