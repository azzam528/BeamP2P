# BeamP2P

BeamP2P is a browser project for peer-to-peer file transfers across networks.
Phase 2 provides a local Go HTTP service and a testable WebSocket connection.
File transfer and peer signaling are planned.

## Architecture and stack

Today, a browser connects to Go's net/http router. Gorilla WebSocket upgrades
the connection and carries temporary JSON diagnostics. Each connection receives
only its own replies. There is no database.

The planned Vite, TypeScript and Tailwind CSS client will use WebSocket for
signaling and WebRTC DataChannel for file bytes. See [PRD.md](PRD.md).

## Repository structure

- `client/` reserves space for the browser application.
- `docs/phase-2-websocket.md` contains the Indonesian tutorial and manual tests.
- `server/cmd/server/` configures and starts the service.
- `server/internal/handler/` contains the health endpoint and tests.
- `server/internal/websocket/` contains connection handling, validation and tests.
- `server/go.mod` and `server/go.sum` describe and verify dependencies.
- `index.html` is an existing standalone file. The backend does not serve it.

## Prerequisites and installation

Install Go 1.27.4 as specified by the module. Use a modern browser for manual
tests. From the repository root in PowerShell, download the dependency.

```powershell
Set-Location server
go mod download
```

## Running the server

From the same directory, run the following command. Press Ctrl+C to stop.

```powershell
go run ./cmd/server
```

## Available endpoints

| Method | URL | Behavior |
| --- | --- | --- |
| GET | http://127.0.0.1:8080/healthz | HTTP 200 with `{"status":"ok"}` |
| GET | ws://127.0.0.1:8080/ws | WebSocket upgrade for version 1 JSON ping and echo |

For local development, the browser page must use HTTP on localhost or
127.0.0.1 with port 5173 or 8080. Messages are limited to 64 KiB and echo
strings to 1024 UTF-8 bytes. See the [browser walkthrough](docs/phase-2-websocket.md).

## Verification

Run in `server/`. The race detector requires CGO and a compatible C compiler on Windows.

```powershell
go vet ./...
go test -v ./...
go test -cover ./...
go test -race ./...
go build ./...
```

For the automated GitHub Actions CI pipeline (backend and frontend), local reproduction steps, failure inspection, and required status checks, see [docs/ci-pipeline.md](docs/ci-pipeline.md).

## Development status and roadmap

- Implemented in Phase 1 and Phase 2 workspaces: health checks, local WebSocket
  upgrade, heartbeat, validation and connection tests.
- Planned: in-memory pairing, WebRTC signaling, browser UI and DataChannel transfers.
- Before production: retire the temporary diagnostics and configure HTTPS,
  WSS, production origins and capacity controls.
