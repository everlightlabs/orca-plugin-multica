# Agent & Contributor Guidelines

## Commit Messages (Conventional Commits)

All commits MUST follow the [Conventional Commits 1.0.0](https://www.conventionalcommits.org/) specification:

```text
<type>[optional scope][!]: <short imperative summary>

[optional body]

[optional footer(s)]
```

Allowed types:
- `feat` — new user-facing capability (minor version bump)
- `fix` — bug fix (patch version bump)
- `refactor` — code restructuring with no behavior change
- `docs` — documentation-only changes (`README.md`, `AGENTS.md`, comments)
- `test` — adding or updating tests or check scenarios
- `chore` — maintenance, release version bumps, tooling, config

Optional scopes: `client`, `worker`, `panel`, `protocol`, `manifest`.
Breaking changes must include `!` after `<type>(scope)` or a `BREAKING CHANGE:` footer.

Examples:
- `feat(client): add direct Multica HTTP API adapter with keyring token`
- `fix(worker): pass --no-start when transitioning issue status`
- `refactor(client): launch agents with concise multica CLI fetch prompt`
- `docs: add AGENTS.md with conventional commits standard`

## Architecture

This is a zero-dependency, buildless Orca ADE `trusted-worker` plugin:
- `orca-plugin.json` — manifest v2 (`engines.orca`, capabilities, panels, commands, status bar items, settings).
- `src/protocol.ts` — shared domain types and `PluginRequests` / `PluginPanelEvents` declaration merging.
- `src/multica-client.ts` — decoupled Multica client adapter (kept independent of Orca UI so it can also back `contributes.taskSources` once Orca opens it).
- `src/worker.ts` — Node worker entry (`export default function activate(orca)` + `export function deactivate()`).
- `src/panel.tsx` — Orca native TSX components panel (no DOM tags, no `className`/`style`, state via `atom`/`read`/`set`/`update`).
- `src/node-shims.d.ts` — minimal Node built-in type shims so `tsc -p .` passes with no `node_modules/`.

## Verification Before Committing

Run all four checks and confirm zero errors/warnings:

```bash
orca plugin validate . --json
npx -p typescript tsc -p .
orca plugin test . --json
orca plugin check . --json
```

## Public Repo Hygiene

- Never commit `.orca/` (generated typings and screenshots), tokens, personal paths, or organization-specific workspace IDs/slugs/ticket names.
- Use generic placeholder fixtures (`Acme Corp`, `MUL-142`, `/workspace/acme-app`) in tests, check scenarios, and docs.
- Update `version` in `orca-plugin.json` and push an annotated `v<version>` tag when cutting a release.
