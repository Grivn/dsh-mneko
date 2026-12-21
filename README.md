# dsh-mneko

Local **Mneko** companion & memory bridge plugin for **DeepSeek Harness (DSH)**.

## Architecture (Zero Source Exposure)

`dsh-mneko` does **not** bundle or expose any Mneko backend or frontend source code. It acts strictly as a thin local Cordis bridge to your locally installed Mneko desktop app or compiled `mnekod` binary:

1. **Local Runtime Discovery (`~/.mneko/runtime.json`)**: Discovers your running local `mnekod` sidecar via `~/.mneko/runtime.json`, verifies `GET /api/v1/health`, and optionally auto-starts the local compiled `mnekod` binary if offline (`autoStart: true`).
2. **Embedded Web UI (`iframe` + `mneko:host:v1`)**:
   - Exposes a loopback-only Host RPC channel (`/mneko-rpc`) so the browser receives an authenticated local `embedUrl` (`http://127.0.0.1:<port>/app/?host=dsh#token=...`) without touching the filesystem.
   - Registers native DSH UI triggers in `sidebar.footer.action` and `conversation.session.header.utilities`, a docked resizable right-side panel (`shell.overlay`) that smoothly expands into the full-viewport Spatial Canvas when Mneko emits `mneko:fullscreen`, and an additive `Mneko` tab in `conversation.view`.
   - Syncs DSH dark/light theme tokens (`mneko:theme`) and active session workspace (`mneko:context`) live into the iframe.
3. **Agent Memory Integration**:
   - Hooks DSH `agent/pre-step` on root agents (skipping subagents) to call local `POST /api/v1/wake` (`agentKind: "dsh"`) for the initial catalog.
   - Registers `mneko_zoom` and `mneko_recall` for local context. The desktop app handles topic changes and task submission. Workers require the complete `MNEKO_ENDPOINT`, `MNEKO_API_KEY`, `MNEKO_USER_ID`, `MNEKO_WINDOW_ID` and `MNEKO_CWD` binding. A missing or rejected worker binding never starts a daemon or opens the desktop connection. A supplied `MNEKO_WAKE_HANDOFF=1` suppresses duplicate injection.

## First use

Install the matching Mneko desktop app or provide a local compiled service with its UI assets. The plugin first checks for a running service. With `autoStart: true`, the first agent turn or opening the panel can start it. On macOS the default installation opens in the background. Multiple windows share the service, which stays available after DSH exits. Use `autoStart: false` for manual startup.

The first panel action enables DSH conversation history only. When Mneko has no configured model and DSH has a local `DEEPSEEK_API_KEY`, the panel offers to copy it once to Mneko's local settings. Only confirmation reads the secret. This uses the official DeepSeek endpoint and subsequent processing can consume API credits. Existing providers, custom endpoints and keys are preserved. Later changes to the DSH key do not sync.

Mneko checks the macOS DeepSeek Harness application for its bundled DSH before looking for a CLI on PATH. An explicitly configured executor takes precedence. Discovery alone does not establish read-only support. Use a verified executor for read-only work. Task receipts return to the initiating session and scheduled reminders go to the desktop.

## Conversation context

Each root session receives the catalog at most once. An existing wake in the session history or a supplied wake skips injection. The only tools are `mneko_zoom` and `mneko_recall`. The bridge does not poll for completions or insert task reports into chat. A user can still open Mneko and explicitly submit a task. Background suggestions and restricted drafts follow the policy in Mneko.

### Desktop settings

In **Settings → Mneko**, open topics or go directly to Mneko’s own connection and model settings. Each switch applies to the current DSH profile. The settings page remains available when the integration is off.

- `enabled` controls the sidebar, conversation tab, agent hooks, tool registration and automatic service startup together. Turning it off leaves the standalone application, data and other plugins in place.
- `injectMemory` supplies the topic catalog once per root session. Turn it off to use lookup tools on demand. Existing messages stay in the conversation.
- `showConversationTab` controls the conversation tab independently of the sidebar.
- `autoStart` allows DSH to start a local service on demand. A running Mneko service can still be used with this switch off.

All four options default to on. The host configuration editor saves only the selected boolean on this plugin’s own entry. Hosts without a writable entry can display the settings read-only. The desktop frame expects an updated Mneko service that accepts the DSH application origin. If the panel cannot connect, update or restart Mneko, then reconnect from DSH.


Wake shows the existing View catalog with a short `mneko_zoom(id)` hint. With no Views it shows `mneko_recall(query)` instead. In Zoom, a directory links to its entries, thread and event details offer Zoom while narrower entries or sources remain, and partial records link to the next page. Only the last page or a result with nothing left to open offers Recall. The plugin renders those hints outside the quoted content.

Both native tools remain available. The host chooses which to call. Recall accepts a natural-language question and optional workspace `scope`. The service still accepts older saved calls with `viewId` or `deep`. An older service without the navigation metadata returns plain results.

The plugin bundles `src/agent-capabilities.json`, the same history boundary and reading hints as the CLI. In a paired checkout, edit `agentCapabilities` in `mneko/server/abi.go`, then run `go test -run '^TestDSHCapabilityContract$' -update-dsh-capabilities` in `mneko/server` and rebuild the plugin. The normal contract test checks parity without changing files.

## Build & Test

```bash
npm run build
npm test
```

## Install into a Local DSH Profile

```bash
dsh plugin --profile web add /path/to/dsh-mneko
```

Then toggle Mneko from the DSH sidebar footer, the session header `Mneko` pill, the `Mneko` conversation view tab, or press `⌥M`.

### Optional Mnemon workbench

The separate local extension `dsh-mnemon-source-mneko` adds conversation topics to the Mnemon workbench. It resolves a DSH workspace ID to its path and calls the local `topics` RPC. This RPC returns topic IDs and display metadata and excludes archived Views, raw source envelopes, task bodies, credentials and workspace fields. Workers cannot browse the catalog.

Selecting a topic sends the cancelable `dsh-mneko:open` event with `detail.viewId`. The bridge opens its companion and passes that View to the embedded Mneko app. The optional Cite action appends the number and title to the current draft. The standalone companion keeps working without this extension.
