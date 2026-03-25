/**
 * Cloudflare Worker + Durable Object chat server.
 * Single chat room — all users share one room.
 */

interface Env {
  CHAT_ROOM: DurableObjectNamespace;
  PASSWORD?: string;
}

// ---- Worker entrypoint ----

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Health check
    if (url.pathname === "/") {
      return new Response("pirc server is running", { status: 200 });
    }

    // WebSocket endpoint
    if (url.pathname === "/ws") {
      const upgradeHeader = request.headers.get("Upgrade");
      if (!upgradeHeader || upgradeHeader !== "websocket") {
        return new Response("Expected WebSocket", { status: 426 });
      }

      // Route to the single chat room Durable Object
      const id = env.CHAT_ROOM.idFromName("main");
      const room = env.CHAT_ROOM.get(id);
      // Forward password config to the DO via header
      const headers = new Headers(request.headers);
      if (env.PASSWORD) {
        headers.set("X-Room-Password", env.PASSWORD);
      }
      return room.fetch(new Request(request.url, { headers, body: request.body, method: request.method }));
    }

    return new Response("Not found", { status: 404 });
  },
};

// ---- Durable Object: ChatRoom ----

interface UserSession {
  ws: WebSocket;
  nick: string;
  quit: boolean;
}

export class ChatRoom {
  private sessions: UserSession[] = [];
  private state: DurableObjectState;
  private sql: SqlStorage;
  private password: string | null = null;

  constructor(state: DurableObjectState) {
    this.state = state;
    this.sql = state.storage.sql;

    // Create messages table if it doesn't exist
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nick TEXT NOT NULL,
        text TEXT NOT NULL,
        ts INTEGER NOT NULL
      )
    `);
  }

  async fetch(request: Request): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];

    // Pick up password from worker header (if configured)
    this.password = request.headers.get("X-Room-Password") || null;

    this.state.acceptWebSocket(server);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const data = typeof raw === "string" ? raw : new TextDecoder().decode(raw);

    let msg: any;
    try {
      msg = JSON.parse(data);
    } catch {
      this.send(ws, { type: "error", message: "Invalid JSON" });
      return;
    }

    // Find existing session for this ws
    let session = this.sessions.find((s) => s.ws === ws);

    // Must auth first
    if (!session) {
      if (msg.type !== "auth" || !msg.nick) {
        this.send(ws, { type: "error", message: "Must authenticate first: send {type:'auth', nick:'yourname'}" });
        return;
      }

      // Check password if server has one configured
      if (this.password && msg.password !== this.password) {
        this.send(ws, { type: "error", message: "Invalid password" });
        ws.close(4001, "Invalid password");
        return;
      }

      const nick = this.sanitizeNick(msg.nick);
      if (!nick) {
        this.send(ws, { type: "error", message: "Invalid nickname" });
        return;
      }

      if (this.sessions.some((s) => s.nick.toLowerCase() === nick.toLowerCase())) {
        this.send(ws, { type: "error", message: "Nick already taken" });
        return;
      }

      session = { ws, nick, quit: false };
      this.sessions.push(session);

      // Confirm auth
      this.send(ws, {
        type: "auth_ok",
        nick,
        users: this.sessions.map((s) => s.nick),
      });

      // Send message history (last 100 messages)
      const history = this.sql
        .exec<{ nick: string; text: string; ts: number }>(
          "SELECT nick, text, ts FROM messages ORDER BY id DESC LIMIT 100"
        )
        .toArray()
        .reverse();

      if (history.length > 0) {
        this.send(ws, { type: "history", messages: history });
      }

      // Notify others
      this.broadcast({ type: "user_joined", nick }, ws);
      return;
    }

    // Handle messages from authenticated users
    switch (msg.type) {
      case "message": {
        if (!msg.text || typeof msg.text !== "string") return;
        const text = msg.text.slice(0, 4000); // limit message size
        const ts = Date.now();

        // Persist to SQLite
        this.sql.exec(
          "INSERT INTO messages (nick, text, ts) VALUES (?, ?, ?)",
          session.nick,
          text,
          ts
        );

        this.broadcast({
          type: "message",
          nick: session.nick,
          text,
          ts,
        });
        break;
      }

      case "nick": {
        const newNick = this.sanitizeNick(msg.nick);
        if (!newNick) {
          this.send(ws, { type: "error", message: "Invalid nickname" });
          return;
        }
        if (this.sessions.some((s) => s !== session && s.nick.toLowerCase() === newNick.toLowerCase())) {
          this.send(ws, { type: "error", message: "Nick already taken" });
          return;
        }
        const oldNick = session.nick;
        session.nick = newNick;
        this.broadcast({ type: "nick_changed", oldNick, newNick });
        break;
      }

      default:
        this.send(ws, { type: "error", message: `Unknown message type: ${msg.type}` });
    }
  }

  async webSocketClose(ws: WebSocket) {
    this.removeSession(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.removeSession(ws);
  }

  private removeSession(ws: WebSocket) {
    const idx = this.sessions.findIndex((s) => s.ws === ws);
    if (idx !== -1) {
      const session = this.sessions[idx];
      this.sessions.splice(idx, 1);
      if (!session.quit) {
        session.quit = true;
        this.broadcast({ type: "user_left", nick: session.nick });
      }
    }
  }

  private send(ws: WebSocket, msg: object) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Connection dead, will be cleaned up
    }
  }

  private broadcast(msg: object, exclude?: WebSocket) {
    const data = JSON.stringify(msg);
    for (const session of this.sessions) {
      if (session.ws !== exclude) {
        try {
          session.ws.send(data);
        } catch {
          // Will be cleaned up on close/error
        }
      }
    }
  }

  private sanitizeNick(nick: unknown): string | null {
    if (typeof nick !== "string") return null;
    const clean = nick.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20);
    return clean.length >= 1 ? clean : null;
  }
}
