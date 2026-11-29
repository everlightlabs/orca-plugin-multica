# Multica Plugin for Orca ADE

Browse, filter, search, and update [Multica](https://multica.ai) work items inside Orca ADE, and launch new Git worktrees and coding agents directly from your tickets.

## Features

- **Multica Sidebar Panel**: Search issues by identifier (`MUL-123`) or keyword, filter by status, project, or "Assigned to me", and read full Markdown descriptions and comments.
- **1-Click Worktree + Agent Launch**: Creates a branch worktree (`mul-123-slug`) in a selected Orca Git repository, uses your canonical Orca default agent and **Chat / CLI** surface setting (with an optional per-launch override under *Launch options*), passes a concise prompt pointing the agent to `multica issue get` and `multica issue comment list`, remembers your Multica project → Orca repo mapping, and optionally moves the ticket to `in_progress` with `--no-start` (avoiding duplicate Multica cloud agent runs).
- **Existing Workspace Support**: Launch an agent or jump straight to an existing Orca workspace from any issue.
- **Status Updates & Comments**: Move tickets across workflow statuses and post comments without leaving Orca.
- **Status Bar & Command Palette**: Live `Multica (N)` in-progress count in the status bar and a `Multica: Refresh Work Items` palette command.

## Requirements

- Orca ADE `>= 1.4.259` with plugins enabled (**Settings → Plugins → Turn on plugins**).
- The `multica` CLI installed and authenticated (`multica auth status`). Works with Multica Cloud and self-hosted Multica instances (`app_url` is auto-detected from `multica config list`).

## Install

Install from GitHub (Orca will display the plugin's capabilities and prompt for approval):

```bash
orca plugin install everlightlabs/orca-plugin-multica
```

Or load a local checkout for development:

```bash
orca plugin dev load /path/to/orca-plugin-multica --json
```

## Settings

Configure under **Settings → Plugins → Multica**:

- **Multica CLI path** — Optional path to `multica` (auto-detects `PATH` and `/Applications/Multica.app` by default).
- **Workspace slug** — Optional fallback slug for issue links (auto-detected from the active CLI workspace).
- **Open issues in** — Choose whether clicking Open on an issue opens in your **Web browser** (default) or **Multica Desktop** (via `multica://open/issue?url=...`).
- **Open statuses** — Comma-separated Multica status keys included in the **Open** filter (defaults to `todo,in_progress,in_review,blocked`, excluding `backlog`; supports custom workspace status keys).
- **Default project filter** — Optional Multica project ID or title substring to pre-select on load.

Agent selection and Chat vs. Terminal surface automatically follow your canonical **Orca Settings → Agents** preferences.

## Development & Checks

No build step or external `node_modules` required:

```bash
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
npx -p typescript tsc -p .
```

## Roadmap

- **Direct HTTP API + Token Auth**: Support connecting directly to the Multica API with a personal access token stored in Orca's OS keyring (`secrets:own`), removing the local CLI dependency.
- **Native Orca Tasks Page (`contributes.taskSources`)**: Orca currently reserves `taskSources` for future releases (`stablyai/orca#26281`). The Multica adapter in `src/multica-client.ts` is kept decoupled so it can plug into `taskSources` once Orca opens it.

## License

[MIT](./LICENSE)
