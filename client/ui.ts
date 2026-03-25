import chalk from "chalk";
import {
  TUI,
  Text,
  Editor,
  Markdown,
  Spacer,
  ProcessTerminal,
  TruncatedText,
  CombinedAutocompleteProvider,
  Container,
  type Component,
  truncateToWidth,
  visibleWidth,
} from "@mariozechner/pi-tui";
import { editorTheme, markdownTheme, colorForNick } from "./themes.js";
import type { ServerMessage } from "../shared/protocol.js";

export interface ChatUI {
  tui: TUI;
  editor: Editor;
  addSystemMessage(text: string): void;
  addChatMessage(nick: string, text: string, ts: number): void;
  addJoinMessage(nick: string): void;
  addLeaveMessage(nick: string): void;
  addNickChange(oldNick: string, newNick: string): void;
  addErrorMessage(text: string): void;
  setUsers(users: string[]): void;
  setNick(nick: string): void;
  clear(): void;
}

/** A header bar showing room name and connected users */
class HeaderBar implements Component {
  private roomName = "#pirc";
  private users: string[] = [];
  private nick = "";

  setUsers(users: string[]) {
    this.users = users;
  }

  setNick(nick: string) {
    this.nick = nick;
  }

  invalidate() {}

  render(width: number): string[] {
    const left = chalk.bold.cyan(` ${this.roomName} `) + chalk.dim(`(${this.nick})`);
    const userList = this.users.length > 0 ? this.users.join(", ") : "—";
    const right = chalk.dim(`users: ${userList} `);

    const leftWidth = visibleWidth(left);
    const rightWidth = visibleWidth(right);
    const gap = Math.max(1, width - leftWidth - rightWidth);

    const line = left + " ".repeat(gap) + right;
    return [truncateToWidth(line, width), chalk.dim("─".repeat(width))];
  }
}

export function createUI(onSubmit: (text: string) => void): ChatUI {
  const terminal = new ProcessTerminal();
  const tui = new TUI(terminal);

  // Header
  const header = new HeaderBar();
  tui.addChild(header);

  // Messages container
  const messages = new Container();
  tui.addChild(messages);

  // Editor
  const editor = new Editor(tui, editorTheme);
  const autocomplete = new CombinedAutocompleteProvider(
    [
      { name: "nick", description: "Change your nickname: /nick <name>" },
      { name: "users", description: "List connected users" },
      { name: "clear", description: "Clear chat messages" },
      { name: "quit", description: "Disconnect and exit" },
    ],
    process.cwd(),
  );
  editor.setAutocompleteProvider(autocomplete);
  tui.addChild(editor);
  tui.setFocus(editor);

  editor.onSubmit = (text: string) => {
    const trimmed = text.trim();
    if (trimmed) onSubmit(trimmed);
  };

  let nick = "";
  let users: string[] = [];

  function addComponent(component: Component) {
    messages.addChild(component);
    tui.requestRender();
  }

  function formatTime(ts: number): string {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return chalk.dim(`${hh}:${mm}`);
  }

  return {
    tui,
    editor,

    addSystemMessage(text: string) {
      addComponent(new Text(chalk.dim.italic(`  ${text}`), 0, 0));
    },

    addChatMessage(senderNick: string, text: string, ts: number) {
      // Bell for messages from others
      if (senderNick !== nick) process.stdout.write("\x07");
      const color = colorForNick(senderNick);
      const prefix = `${formatTime(ts)} ${color(senderNick)}`;
      // For short plain messages, use Text; for longer/markdown use Markdown
      if (text.includes("\n") || text.includes("```") || text.includes("**") || text.includes("# ")) {
        addComponent(new Text(`${prefix}:`, 0, 0));
        addComponent(new Markdown(text, 2, 0, markdownTheme));
      } else {
        addComponent(new Text(`${prefix}: ${text}`, 0, 0));
      }
    },

    addJoinMessage(joinNick: string) {
      const color = colorForNick(joinNick);
      addComponent(new Text(chalk.dim(`  → ${color(joinNick)} joined`), 0, 0));
    },

    addLeaveMessage(leaveNick: string) {
      const color = colorForNick(leaveNick);
      addComponent(new Text(chalk.dim(`  ← ${color(leaveNick)} left`), 0, 0));
    },

    addNickChange(oldNick: string, newNick: string) {
      const oldColor = colorForNick(oldNick);
      const newColor = colorForNick(newNick);
      addComponent(new Text(chalk.dim(`  ~ ${oldColor(oldNick)} is now ${newColor(newNick)}`), 0, 0));
    },

    addErrorMessage(text: string) {
      addComponent(new Text(chalk.red(`  ✗ ${text}`), 0, 0));
    },

    setUsers(newUsers: string[]) {
      users = newUsers;
      header.setUsers(users);
      tui.requestRender();
    },

    setNick(newNick: string) {
      nick = newNick;
      header.setNick(nick);
      tui.requestRender();
    },

    clear() {
      messages.children.splice(0, messages.children.length);
      tui.requestRender();
    },
  };
}
