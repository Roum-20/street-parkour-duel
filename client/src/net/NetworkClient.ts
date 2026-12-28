import { Client, type Room } from "colyseus.js";
import {
  DEFAULT_SERVER_PORT,
  MSG_INPUT,
  MSG_REMATCH,
  MSG_VFX,
  ROOM_NAME,
  type ClientInputMessage,
  type DuelRoomState,
  type VfxEventMessage,
} from "@spd/shared";

export function resolveServerUrl(): string {
  const envUrl = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (envUrl && envUrl.trim().length > 0) return envUrl.trim();
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  const host = window.location.hostname || "localhost";
  return `${protocol}://${host}:${DEFAULT_SERVER_PORT}`;
}

export class NetworkClient {
  public readonly serverUrl: string;
  public room: Room<DuelRoomState> | null = null;
  private client: Client;

  public onVfx?: (event: VfxEventMessage) => void;
  public onDisconnect?: (reason: string) => void;

  constructor(serverUrl: string = resolveServerUrl()) {
    this.serverUrl = serverUrl;
    this.client = new Client(this.serverUrl);
  }

  public get sessionId(): string {
    return this.room?.sessionId ?? "";
  }

  public async joinDuel(name: string): Promise<Room<DuelRoomState>> {
    const room = await this.client.joinOrCreate<DuelRoomState>(ROOM_NAME, { name });
    this.room = room;

    room.onMessage(MSG_VFX, (event: VfxEventMessage) => {
      this.onVfx?.(event);
    });

    room.onLeave((code) => {
      this.onDisconnect?.(`Disconnected (code ${code})`);
    });

    return room;
  }

  public sendInput(input: ClientInputMessage): void {
    this.room?.send(MSG_INPUT, input);
  }

  public sendRematch(): void {
    this.room?.send(MSG_REMATCH);
  }

  public async leave(): Promise<void> {
    if (this.room) {
      await this.room.leave();
      this.room = null;
    }
  }
}
