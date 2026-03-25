# pirc

Terminal chat for you and your coworkers. Server runs on Cloudflare Workers, client uses [pi-tui](https://github.com/badlogic/pi-mono/tree/main/packages/tui).

## Quick Start

Connect to the default server:

```bash
git clone https://github.com/vegarsti/pirc
cd pirc
npm install
npx tsx client/index.ts --nick yourname
```

That's it — you're in the chat. Share the command with coworkers (they just change the `--nick`).

## Slash Commands

| Command         | Description          |
|-----------------|----------------------|
| `/nick <name>`  | Change your nickname |
| `/users`        | Show connected users |
| `/clear`        | Clear chat messages  |
| `/quit`         | Disconnect and exit  |

## Editor Keys

| Key                | Action           |
|--------------------|------------------|
| `Enter`            | Send message     |
| `Alt+Enter`        | New line         |
| `Tab`              | Autocomplete     |
| `/`                | Show commands    |
| `Ctrl+C`           | Exit             |

## Deploy Your Own Server

You'll need a [Cloudflare account](https://dash.cloudflare.com/sign-up) and [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/).

1. **Install dependencies:**

   ```bash
   cd server
   npm install
   ```

2. **Edit `server/wrangler.toml`** — change the `name` to something unique:

   ```toml
   name = "pirc-myteam"
   ```

3. **(Optional) Set a password** — clients will need it to connect:

   ```bash
   npx wrangler secret put PASSWORD
   ```

   Leave this step out for an open server.

4. **Deploy:**

   ```bash
   npx wrangler deploy
   ```

   Wrangler will print your server URL, e.g. `https://pirc-myteam.yourname.workers.dev`.

5. **Connect clients to your server:**

   ```bash
   npx tsx client/index.ts --server wss://pirc-myteam.yourname.workers.dev --nick yourname
   ```

   If the server has a password:

   ```bash
   npx tsx client/index.ts --server wss://pirc-myteam.yourname.workers.dev --nick yourname --password secret123
   ```

## Architecture

- **Server:** Cloudflare Worker + Durable Object with SQLite storage. Messages are persisted — the last 100 are sent to clients on connect.
- **Client:** Node.js terminal UI over WebSocket.
