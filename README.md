# dsh-mneko

Local **Mneko** companion & OptMem memory bridge plugin for **DeepSeek Harness (DSH)**.

## Architecture (Zero Source Exposure)

`dsh-mneko` does **not** bundle or expose any Mneko backend or frontend source code. It acts strictly as a thin local Cordis bridge to your locally installed Mneko desktop app or compiled `mnekod` binary:

1. **Local Runtime Discovery (`~/.mneko/runtime.json`)**: Discovers your running local `mnekod` sidecar via `~/.mneko/runtime.json`, verifies `GET /api/v1/health`, and optionally auto-starts the local compiled `mnekod` binary if offline (`autoStart: true`).
2. **Embedded Web UI (`iframe` + `mneko:host:v1`)**:
   - Exposes a loopback-only Host RPC channel (`/mneko-rpc`) so the browser receives an authenticated local `embedUrl` (`http://127.0.0.1:<port>/app/?host=dsh#token=...`) without touching the filesystem.
   - Registers native DSH UI triggers in `sidebar.footer.action` and `conversation.session.header.utilities`, a docked resizable right-side panel (`shell.overlay`) that smoothly expands into the full-viewport Spatial Canvas when Mneko emits `mneko:fullscreen`, and an additive `Mneko` tab in `conversation.view`.
   - Syncs DSH dark/light theme tokens (`mneko:theme`) and active session workspace (`mneko:context`) live into the iframe.
3. **Agent OptMem Integration**:
   - Hooks DSH `agent/pre-step` on root agents (skipping subagents) to call local `POST /api/v1/wake` (`agentKind: "dsh"`) and inject deduplicated `[MEM]` progressive memory & habits.
   - Registers thin local HTTP-proxy tools (`mneko_zoom`, `mneko_recall`). Mneko indexes conversations directly. The agent can inspect their evidence while editing, rebuilding, and removing views stay in the user interface. Root sessions can delegate through `mneko_invoke` and inspect status through `mneko_workers`. A task ID retrieves a recent receipt after the worker exits. A short topic keyword finds up to five matching receipts. Worker processes with `MNEKO_NO_INVOKE=1` omit both tools.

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
