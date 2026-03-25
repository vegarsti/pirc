#!/usr/bin/env node

/**
 * pirc — terminal chat client
 *
 * Usage:
 *   npx tsx client/index.ts --server wss://pirc.yourname.workers.dev --nick yourname
 */

import WebSocket from "ws";
import { createUI } from "./ui.js";
import type { ClientMessage, ServerMessage } from "../shared/protocol.js";

// ---- Parse CLI args ----

const DEFAULT_SERVER = "wss://pirc.vegard-stikbakke.workers.dev";

function parseArgs(): { server: string; nick: string; password?: string } {
  const args = process.argv.slice(2);
  let server = DEFAULT_SERVER;
  let nick = "";
  let password: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if ((args[i] === "--server" || args[i] === "-s") && args[i + 1]) {
      server = args[++i];
    } else if ((args[i] === "--nick" || args[i] === "-n") && args[i + 1]) {
      nick = args[++i];
    } else if ((args[i] === "--password" || args[i] === "-p") && args[i + 1]) {
      password = args[++i];
    } else if (args[i] === "--help" || args[i] === "-h") {
      console.log("Usage: pirc --nick <name> [--server <url>]");
      console.log("");
      console.log("Options:");
      console.log("  -n, --nick <name>    Your nickname (required)");
      console.log(`  -s, --server <url>   WebSocket server URL (default: ${DEFAULT_SERVER})`);
      console.log("  -p, --password <pw>  Server password (if required)");
      console.log("  -h, --help           Show this help");
      process.exit(0);
    }
  }

  if (!nick) {
    console.error("Error: --nick is required");
    console.error("Usage: pirc --nick <name>");
    process.exit(1);
  }

  // Normalize server URL to include /ws
  if (!server.endsWith("/ws")) {
    server = server.replace(/\/$/, "") + "/ws";
  }

  return { server, nick, password };
}

// ---- Main ----

function main() {
  const { server, nick, password } = parseArgs();
  let currentNick = nick;
  let ws: WebSocket;
  let connected = false;

  function send(msg: ClientMessage) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  // Create UI
  const ui = createUI((text: string) => {
    // Handle slash commands
    if (text.startsWith("/")) {
      const parts = text.slice(1).split(/\s+/);
      const cmd = parts[0].toLowerCase();

      switch (cmd) {
        case "nick": {
          const newNick = parts[1];
          if (!newNick) {
            ui.addErrorMessage("Usage: /nick <name>");
            return;
          }
          send({ type: "nick", nick: newNick });
          return;
        }

        case "users":
          ui.addSystemMessage(`Connected users: ${ui.tui.children.length > 0 ? "(see header)" : "unknown"}`);
          return;

        case "clear":
          ui.clear();
          return;

        case "quit":
          cleanup();
          return;

        default:
          ui.addErrorMessage(`Unknown command: /${cmd}`);
          return;
      }
    }

    // Regular message
    send({ type: "message", text });
  });

  ui.setNick(currentNick);
  ui.addSystemMessage(`Connecting to ${server}...`);
  ui.tui.start();

  // Connect
  function connect() {
    ws = new WebSocket(server);

    ws.on("open", () => {
      connected = true;
      send({ type: "auth", nick: currentNick, ...(password && { password }) });
    });

    ws.on("message", (raw: WebSocket.Data) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      switch (msg.type) {
        case "auth_ok":
          currentNick = msg.nick;
          ui.setNick(currentNick);
          ui.setUsers(msg.users);
          ui.addSystemMessage(`Connected as ${currentNick}`);
          break;

        case "error":
          ui.addErrorMessage(msg.message);
          break;

        case "message":
          ui.addChatMessage(msg.nick, msg.text, msg.ts);
          break;

        case "user_joined":
          ui.addJoinMessage(msg.nick);
          // Re-fetch user list — add to local list
          ui.setUsers([...new Set([...getCurrentUsers(), msg.nick])]);
          break;

        case "user_left":
          ui.addLeaveMessage(msg.nick);
          ui.setUsers(getCurrentUsers().filter((u) => u !== msg.nick));
          break;

        case "nick_changed":
          ui.addNickChange(msg.oldNick, msg.newNick);
          if (msg.oldNick === currentNick) {
            currentNick = msg.newNick;
            ui.setNick(currentNick);
          }
          ui.setUsers(getCurrentUsers().map((u) => (u === msg.oldNick ? msg.newNick : u)));
          break;

        case "history":
          for (const m of msg.messages) {
            ui.addChatMessage(m.nick, m.text, m.ts);
          }
          break;

        case "users":
          ui.setUsers(msg.users);
          break;
      }
    });

    ws.on("close", () => {
      if (connected) {
        connected = false;
        ui.addSystemMessage("Disconnected. Reconnecting in 3s...");
        setTimeout(connect, 3000);
      }
    });

    ws.on("error", (err: Error) => {
      ui.addErrorMessage(`Connection error: ${err.message}`);
    });
  }

  // Track users locally
  let localUsers: string[] = [];
  const origSetUsers = ui.setUsers.bind(ui);
  ui.setUsers = (users: string[]) => {
    localUsers = users;
    origSetUsers(users);
  };
  function getCurrentUsers(): string[] {
    return localUsers;
  }

  function cleanup() {
    try {
      ws?.close();
    } catch {}
    ui.tui.stop();
    process.exit(0);
  }

  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);

  connect();
}

main();
