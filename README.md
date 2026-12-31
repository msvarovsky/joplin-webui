# Joplin WebUI

[![Docker Hub](https://img.shields.io/badge/Docker_Hub-msvarovsky%2Fjoplin--webui-2496ED?logo=docker&logoColor=white)](https://hub.docker.com/r/msvarovsky/joplin-webui)

A fast, keyboard-friendly web client for [Joplin Server](https://github.com/laurent22/joplin/blob/dev/packages/server/README.md). Sign in to your own server, browse your notebooks and tags, search, and read and edit your notes from any browser.

> Unofficial. This project is not affiliated with or endorsed by the Joplin project. It was implemented with the help of AI.

![The editor on a desktop, with notebooks and the note list, next to a note on a phone](docs/screenshots/overview.png)

## Contents

- [What it does](#what-it-does)
- [How it works](#how-it-works)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Deploying](#deploying)
- [Using it](#using-it)
- [Limitations](#limitations)
- [Development](#development)
- [Project layout](#project-layout)

## What it does

- **Connect to your own Joplin Server**, or switch between several.
- **Read and write notes** in Markdown, with attachments and audio recording.
- **Organise** them with notebooks and tags.
- **Fuzzy search** as you type, matching parts of words and forgiving typos.
- **Keep them safe** with end-to-end encryption, a Trash, conflict protection and backups.
- **Manage** your account and preferences, and users if you are an admin.
- **Use it anywhere**: on desktop or phone, with mouse, touch or keyboard.

## How it works

The app talks to Joplin Server's own sync API, the same one the desktop and mobile apps use (`/api/sessions`, `/api/items/root:/…:/content`, `/api/items/root:/:/delta`, `/api/locks`). It does not use Joplin's local "Data API" (the `/notes` endpoints on port 41184), because Joplin Server doesn't offer it.

1. **Sync** walks the server's change feed, downloads changed item files, parses them, and stores them in a local **IndexedDB** index (via [Dexie](https://dexie.org/)) in your browser. Browsing and search then run locally, so they are instant.
2. **Edits** re-read the note from the server, check it hasn't changed since you started, patch only the fields you changed (the title, the body and the update times) into the server's own text, and upload it. Properties the app doesn't know about are kept as they were, so other Joplin apps lose nothing.
3. **Same origin.** The browser only ever calls `/api` on the web UI's own address. A small proxy in the dev and preview servers (`vite/joplinProxy.ts`) forwards those calls to the Joplin Server you chose on the login page, so the server's CORS settings don't matter.

Built with [SvelteKit](https://svelte.dev/docs/kit) (Svelte 5), TypeScript and Vite. Markdown is rendered with `markdown-it` and sanitised with DOMPurify.

## Getting started

You need Node.js and a Joplin Server to sign in to.

```bash
npm install
npm run dev
```

Open http://localhost:5173 and sign in with your server's address, email and password. The dev server listens on all interfaces, so it is reachable from other devices on your network.

### Trying it without a server of your own

A throwaway Joplin Server for development is included (needs Docker):

```bash
docker compose -f deploy/docker-compose.dev.yml up -d
node scripts/seed.mjs
```

Then sign in to `http://localhost:22300` as `admin@localhost` with password `admin`. The seed script adds a few notebooks, notes, a tag and an image. These credentials are Joplin Server's defaults for a fresh install; never use them on anything real.

## Configuration

Set these environment variables before starting the dev or preview server. All are optional.

| Variable | What it does |
|---|---|
| `DEFAULT_JOPLIN_SERVER` | The server offered on the login page, e.g. `http://rpi:3020`. When `JOPLIN_ALLOWED_SERVERS` is set, the page lists the allowed servers instead, so include this one there. |
| `JOPLIN_ALLOWED_SERVERS` | Comma-separated server addresses. If set, the proxy only forwards to these. **Set this for anything beyond a trusted LAN.** |
| `JOPLIN_UPSTREAM_HOST` | The `Host` header sent to the server, e.g. `192.168.1.14:3020`. One value, used for every server. See below. |

```bash
DEFAULT_JOPLIN_SERVER=http://rpi:3020 JOPLIN_UPSTREAM_HOST=192.168.1.14:3020 npm run dev
```

On Windows PowerShell:

```powershell
$env:DEFAULT_JOPLIN_SERVER='http://rpi:3020'; $env:JOPLIN_UPSTREAM_HOST='192.168.1.14:3020'; npm run dev
```

**"Invalid origin" when signing in?** Joplin Server rejects requests whose `Host` doesn't match its configured `APP_BASE_URL`. If you reach the server by a different name than that (a hostname, a Tailscale name, another IP), set `JOPLIN_UPSTREAM_HOST` to the host from its `APP_BASE_URL`. It applies to every server, so leave it unset if you allow more than one.

**Security.** Without `JOPLIN_ALLOWED_SERVERS`, anyone who can reach the web UI can make its host fetch arbitrary web addresses through the proxy. That is fine on a trusted network and not on the internet.

## Deploying

### Docker Hub image

A ready-made image for `amd64` and `arm64` (e.g. a Raspberry Pi) is on [Docker Hub](https://hub.docker.com/r/msvarovsky/joplin-webui), so you don't need to build anything:

```bash
docker run -d --name Joplin-WebUI -p 5173:5173 -e DEFAULT_JOPLIN_SERVER=http://rpi:3020 -e JOPLIN_ALLOWED_SERVERS=http://rpi:3020 msvarovsky/joplin-webui
```

Use your own server's address in both variables (see [Configuration](#configuration)), then open http://localhost:5173.

### Building it yourself

```bash
npm run build      # static output with an index.html fallback, using adapter-static
npm run preview    # serves the build on port 5173, with the /api proxy
```

The browser always calls `/api` on the page's own address, so whatever serves the build also has to forward `/api` to your Joplin Server. The easiest way is `npm run preview`, which includes the proxy and the settings above. A plain static host would need an equivalent reverse proxy in front of it. That proxy would also have to read the `X-Joplin-Server` request header that the app sends to say which server a request is for. The preview server answers two more addresses: `/__config` (the default and allowed servers, for the login page) and `/__youtube-thumb/<video id>` (fetches the thumbnail from YouTube, so the host needs internet access for that).

### Docker Compose

[`deploy/docker-compose.yml`](deploy/docker-compose.yml) runs the web UI next to a Joplin Server. [`deploy/Dockerfile`](deploy/Dockerfile) builds the UI and serves it with `npm run preview`, so the `/api` proxy comes with it.

```bash
docker compose -f deploy/docker-compose.yml up -d --build
```

The file, in full:

```yaml
# Joplin WebUI together with a Joplin Server to sign in to.
#
#   docker compose -f deploy/docker-compose.yml up -d --build
#
# Then open http://localhost:5173. A fresh Joplin Server has one account, admin@localhost / admin:
# sign in and change that password straight away (Settings -> Account).
#
# Already have a Joplin Server? Delete the `joplin` service and `depends_on`, and set DEFAULT_JOPLIN_SERVER
# (and JOPLIN_ALLOWED_SERVERS) below to its address.
services:
  webui:
    # The image is tagged joplin-webui and the container is named Joplin-WebUI (see it with `docker ps`).
    image: joplin-webui
    container_name: Joplin-WebUI
    build:
      context: ..
      dockerfile: deploy/Dockerfile
    ports:
      - "5173:5173"
    environment:
      # The server the login page offers, reached from inside the compose network.
      DEFAULT_JOPLIN_SERVER: http://joplin:22300
      # Only this server can be proxied to. Without this line, anyone who can open the web UI could make
      # it fetch any address. Add more servers, comma-separated, if you want to allow them.
      JOPLIN_ALLOWED_SERVERS: http://joplin:22300
      # Joplin Server only answers to the host in its APP_BASE_URL (below), not to "joplin:22300", so the
      # proxy has to say it's talking to that host. Keep this equal to the host part of APP_BASE_URL.
      JOPLIN_UPSTREAM_HOST: localhost:22300
    depends_on:
      - joplin
    restart: unless-stopped

  joplin:
    image: joplin/server:latest
    ports:
      # Published so the Joplin desktop and mobile apps can sync with it too. Localhost only, as it still
      # has the default admin account until you change it.
      - "127.0.0.1:22300:22300"
    environment:
      APP_PORT: 22300
      # The address the Joplin apps will use. Change it (and JOPLIN_UPSTREAM_HOST above) when you put the
      # server behind a real domain, e.g. https://joplin.example.com
      APP_BASE_URL: http://localhost:22300
      # SQLite keeps this example to a single container. For real use, switch to PostgreSQL, see
      # https://github.com/laurent22/joplin/blob/dev/packages/server/README.md
      DB_CLIENT: sqlite3
    volumes:
      - joplin-data:/home/joplin
    restart: unless-stopped

volumes:
  joplin-data:
```

It builds the image from the [`Dockerfile`](deploy/Dockerfile) next to it (the `build` section above), so you don't need to build anything first.

Open http://localhost:5173 and sign in as `admin@localhost` with password `admin` (a fresh Joplin Server's default account). **Change that password straight away** under Settings → Account.

The web UI image is tagged `joplin-webui` and its container is named **Joplin-WebUI**, so you can manage it by that name: `docker logs Joplin-WebUI`, `docker restart Joplin-WebUI`, `docker stop Joplin-WebUI`. (Because the name is fixed, Compose can't run two copies of it side by side; delete the `container_name` line if you need that.)

The example sets the three [environment variables](#configuration) for you:

- `DEFAULT_JOPLIN_SERVER` and `JOPLIN_ALLOWED_SERVERS` point at the `joplin` container, and the allow-list means the proxy can reach nothing else.
- `JOPLIN_UPSTREAM_HOST` is `localhost:22300`, matching the server's `APP_BASE_URL`. The web UI reaches the server as `joplin:22300`, which Joplin Server would otherwise refuse as an invalid origin.

Already have a Joplin Server? Delete the `joplin` service and the `depends_on` line, and set `DEFAULT_JOPLIN_SERVER`, `JOPLIN_ALLOWED_SERVERS` and, if needed, `JOPLIN_UPSTREAM_HOST` to your server's details.

The example uses SQLite to stay a single container, and publishes the server on localhost only. For real use, put it on PostgreSQL and a proper domain by following the [Joplin Server Docker guide](https://github.com/laurent22/joplin/blob/dev/packages/server/README.md), then update `APP_BASE_URL` and `JOPLIN_UPSTREAM_HOST` to match.

### Jenkins

The [`Jenkinsfile`](Jenkinsfile) builds and starts the root [`docker-compose.yml`](docker-compose.yml), which is the setup for one particular host, not an example to copy as it is. It publishes the web UI on port 2611, joins the external Docker network `hostuju-cloudflare`, and has that host's Joplin Server address written into it. The pipeline passes the build number in as `APP_VERSION`, shown next to the app name as `v0.<build number>`; a build made by hand shows `dev`.

## Using it

### Signing in

Pick a server or add one with **+**, then sign in with your email and password. Saved servers are kept in your browser. If the host sets `JOPLIN_ALLOWED_SERVERS`, only those servers can be signed in to.

### Notes

- **Sidebar**: All notes, your notebooks with their note counts, the Trash, and your tags. The `+` buttons create notebooks and tags. The `…` on a notebook opens its menu (new note, new sub-notebook, rename, move, delete). A notebook can move into another one or to the top level, but not into itself or its own sub-notebooks. The tag-and-gear button next to **Tags** opens the tag manager, where you rename and delete tags.
- **Middle panel**: the notes in the open notebook. The arrow in its heading goes up one level. With **Show sub-notebooks in the note list** (Settings → Preferences) its sub-notebooks are listed above the notes, with their note counts. A click on a tag in the sidebar shows the notes that have it (several tags: any of them); the **−** inside the tag hides the notes that have it; pressing the active one again turns it off. Under the heading, any tags you're filtering by appear as chips (excluded ones marked “not”); the `×` on a chip drops that tag, and **Clear tags** drops them all. The sort button orders by updated time, created time or title, and clicking the field already in use reverses it. The `…` on a note moves it to another notebook or deletes it.
- **Right panel**: the open note. Click the title or the body to edit, or the notebook's name to move the note to another notebook. Task lists show as checkboxes. On a phone, the arrow at the top goes back to the list.
- **Notebook icons**: a name that starts with an emoji (e.g. `🍲 Recipes`) shows it as the icon, and sorting ignores it. **Colour notebook icons** (Settings → Preferences) colours the other icons in the sidebar by name.
- **Header**: the sync button syncs now and shows when it last did. The arrow beside it offers **Sync** and **Resync**; Resync deletes the local copy and downloads everything again, changing nothing on the server. Every sign-in does the same. Signing out removes the local copy from the browser.
- **YouTube links**: saving a note with a new one puts the video's thumbnail above it. Switch this off with **Add YouTube thumbnails** (Settings → Preferences).
- **Fuzzy search** (Settings → Preferences) is on by default: notes that nearly match are listed below the exact ones. It searches titles and bodies, and forgives a typo in words of 3 or more letters. Tags can be added, and the typo tolerance changed.
- **Trash**: deleting moves notes and notebooks there, as the Joplin apps do, with an Undo. From the Trash you can restore a note or delete it permanently, which can't be undone.
- **Drag and drop**: drag a note onto a notebook to move it, drag a notebook onto another one to put it inside (or onto the **Notebooks** heading to move it to the top level; a dragged notebook moves only after you confirm), or drag a tag from the sidebar onto a note to attach it.
- **Safe editing**: saving detects that a note changed on the server while you were editing, and leaving with unsaved changes asks first. Writes take the same sync lock the Joplin apps use.
- **Phone**: the sidebar becomes a drawer and the panes stack. The search box widens while you type; on very narrow screens it opens from a magnifier button, on a row of its own.
- **Dialogs** close if you click outside them, which counts as Cancel.
- **Search**: press `/` or Space to jump to the search box. Results show a preview and, outside a notebook, the notebook's name. Enter focuses the first result. In the search box, Esc clears the search and any tag filter.

### Backup and restore

Both are under **Settings → Server**.

**Download backup** saves a `.jex` file (Joplin's export format) with your notes, notebooks, tags and attachments, including what is in the Trash. It is read from the server, not from the browser's copy. If anything fails to download, you get an error instead of an incomplete file.

**Restore from file…** takes a `.jex` file and, after you confirm, adds its contents in a new notebook called “Restored <date and time>”.

- What you already have isn't changed or replaced, so restoring notes you still have gives you a second copy. A tag with the same name is reused.
- Notes that were in the Trash go to the Trash again.
- If an upload fails, what was already uploaded is removed again.

Joplin apps can import the file too. In the desktop app that is **File → Import → JEX**.

**Keep the file safe**, as it is not encrypted. With encryption unlocked, encrypted items are backed up decrypted; otherwise they are left out and the page says how many.

### Encryption

If the server uses Joplin's end-to-end encryption, the app asks for the **encryption password**. With it, notes, notebooks, tags and attachments are decrypted in the browser, and everything saved here is encrypted before it is uploaded. Without it, encrypted notes are listed as "Encrypted note" and editing is off. A lock in the header shows that encryption is on: closed when every note is stored encrypted, open when some are still readable on the server. Those notes, such as ones in shared notebooks, carry an open lock of their own.

At sign-in the app first tries the sign-in password, and asks only if the encryption password is a different one. Using the same one is convenient, but the server receives the sign-in password, so the encryption no longer protects the notes from whoever runs the server. Changing the sign-in password doesn't change the encryption password. The keys are kept for the browser tab. Decrypted notes are cached in the browser and removed on sign-out; if you only close the tab, they are removed at the next sign-in. Over plain HTTP the connection itself is not protected, so use HTTPS outside a network you trust.

Encryption can be switched on in **Settings → Server**: choose the sign-in password (asked for only if the page was reloaded since you signed in) or a new one, and the app downloads a backup, creates the key and encrypts what is on the server. It can be switched off there too: after a backup download, everything is uploaded again readable; the key stays, so it can be switched on again. If either is interrupted, the same card offers to finish.

### Keyboard

| Key | Where | Does |
|---|---|---|
| `↑` `↓` `Home` `End` | notebooks, notes | Move through them. Each notebook or note opens as you reach it. |
| `→` or `Enter` | a notebook | Go into its notes. It lands on the note that was open or last open there. |
| `→` | a note | Go into the note view. |
| `Enter` | a note | Start editing it. |
| `Delete` | a note | Move it to the Trash. In the Trash, delete it permanently, after asking. |
| `←` | a note | Back to the notebook. |
| `←` | the note view | Back to the note list. |
| `/` or Space | anywhere | Focus the search box. |
| `Ctrl`+`S`, `Esc` | editor | Save, cancel. |
| `Ctrl`+`B`, `I`, `K` | editor, Markdown text | Bold, italic, link. |
| `Ctrl`+`Enter` | editor, code block | Continue below the block. |

On a Mac, use `⌘` for `Ctrl`. The formatting buttons show the rest of the shortcuts in their tooltips. The editor also takes Jira-style typing: `h2.`, `*`, `#`, `[]`, `bq.` or `{code}` followed by a space at the start of a line, and `*bold*`, `_italic_` or `{{code}}` followed by a space within it.

## Limitations

- **Encryption.** Changing the encryption password is done in a Joplin app. Shared notebooks with their own keys aren't supported, and data written by old Joplin versions (the SJCL formats) can be read but has only been checked against this app's own samples.
- **Older sync format.** If the server's sync format predates the Trash (versions before 3), deleting notes and notebooks from here is disabled, because other apps wouldn't see the deletion.
- **Plain Markdown.** Notes are edited as Markdown (with a formatting toolbar and an editable preview). Rich features that only exist in the desktop app are not available.
- **Audio recording** needs HTTPS or `localhost`, because browsers allow the microphone only there.
- **Touch screens** don't support the drag-and-drop shortcuts; use the menus.
- **Backups are built in memory**, so very large attachments may be more than the browser can hold.
- **One server at a time.** You can pick a different server on the login page, but a signed-in session talks to one.

## Development

```bash
npm run dev       # dev server on :5173
npm run check     # svelte-check and TypeScript
npm test          # unit tests (vitest)
npm run build     # production build
```

**End-to-end tests** use Playwright and expect a seeded Joplin Server on port 22300:

```bash
docker compose -f deploy/docker-compose.dev.yml up -d
node scripts/seed.mjs
npx playwright install chromium   # first time only
npx playwright test
```

The dev server starts itself, or is reused if it's already running.

## Project layout

```
src/
  routes/            the page (notes), login, and settings
  lib/
    joplin/          the server client, sync, local DB, serializer, edits, queries, backup
    editor/          Markdown formatting commands for the editor
    render/          Markdown to safe HTML
    settings/        the settings sections
    dnd.svelte.ts    shared drag-and-drop state
    *.svelte         the UI components (sidebar, note list, note view, dialogs…)
vite/joplinProxy.ts  forwards /api to the chosen Joplin Server
deploy/              Dockerfile and Compose files: the web UI plus a Joplin Server, and a dev-only server
docker-compose.yml   with Jenkinsfile: the deployment to one particular host
scripts/seed.mjs     fills that server with sample data
e2e/                 Playwright tests
```

## License

[AGPL-3.0-or-later](LICENSE) © 2026 Martin Svárovský.

Reading of the item format (`src/lib/joplin/serializer.ts`) is ported from [Joplin](https://github.com/laurent22/joplin), © Laurent Cozic, under the same license.
