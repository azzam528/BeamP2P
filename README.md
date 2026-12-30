# BeamP2P

[![CI](https://github.com/azzam528/BeamP2P/actions/workflows/ci.yml/badge.svg)](https://github.com/azzam528/BeamP2P/actions/workflows/ci.yml)
![Go](https://img.shields.io/badge/Go-1.27-00ADD8?logo=go&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![WebRTC](https://img.shields.io/badge/WebRTC-333333?logo=webrtc&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Nginx](https://img.shields.io/badge/Nginx-009639?logo=nginx&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white)

**Browser-to-browser file transfer powered by WebRTC.**

BeamP2P is a peer-to-peer file transfer application that enables users to send files directly between browsers without creating an account, installing an application, or uploading files to centralized storage.

Users can connect through a six-digit room code or QR code, verify their connection, and transfer files through an encrypted WebRTC DataChannel.

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [How It Works](#how-it-works)
- [Getting Started](#getting-started)
- [Local Development](#local-development)
- [Docker Deployment](#docker-deployment)
- [Environment Variables](#environment-variables)
- [Project Structure](#project-structure)
- [Testing](#testing)
- [Continuous Integration](#continuous-integration)
- [Security](#security)
- [Networking](#networking)
- [Troubleshooting](#troubleshooting)
- [Roadmap](#roadmap)
- [Documentation](#documentation)

---

## Overview

BeamP2P explores how modern browser technologies can enable direct file transfers across devices and networks.

The project combines software engineering, computer networking, application security, and DevOps practices.

### Core Principles

- **Peer-to-peer communication** — File contents travel directly between connected browsers.
- **Zero server-side file storage** — The signaling server does not store transferred files.
- **No authentication required** — Users can establish temporary sessions without registration.
- **Explicit consent** — Receivers must approve incoming file transfers.
- **Privacy-conscious design** — Temporary room management and minimal server-side data processing.
- **Cross-platform accessibility** — Designed for modern browsers across different operating systems.

---

## Features

### File Transfer

- Direct browser-to-browser file transfer
- WebRTC DataChannel communication
- Six-digit room pairing
- QR code pairing
- File metadata exchange
- Explicit file acceptance and rejection
- Chunk-based file transfer
- Real-time transfer progress
- Transfer speed calculation
- Estimated time remaining
- Transfer cancellation
- Retry from the beginning
- Download through browser-generated Blob URLs

### Connection Management

- WebSocket signaling
- Temporary room management
- Automatic room expiration
- ICE candidate exchange
- STUN-based NAT traversal
- Peer verification
- Connection timeout handling
- Backpressure management
- Connection and resource cleanup

### Security

- WebRTC DTLS encryption
- Peer verification codes
- WebSocket origin validation
- Rate limiting
- Runtime message validation
- File metadata sanitization
- Resource usage restrictions
- Security-conscious logging
- HTTP security headers
- Non-root backend container

### DevOps & Infrastructure

- Docker containerization
- Multi-stage Docker builds
- Docker Compose orchestration
- Nginx reverse proxy
- Internal Docker networking
- Container healthchecks
- GitHub Actions CI
- Automated backend and frontend testing
- Playwright end-to-end testing

---

## Technology Stack

| Category | Technology | Purpose |
|---|---|---|
| Frontend | TypeScript | Application logic and type safety |
| Build Tool | Vite | Development server and production builds |
| Styling | Tailwind CSS | User interface styling |
| Backend | Go | Signaling and room management |
| WebSocket | Gorilla WebSocket | Real-time signaling communication |
| Peer Communication | WebRTC | Direct browser communication |
| Data Transport | RTCDataChannel | Binary file transfer |
| NAT Traversal | STUN | Network address discovery |
| Web Server | Nginx | Static file serving and reverse proxy |
| Containerization | Docker | Application packaging |
| Orchestration | Docker Compose | Multi-container management |
| CI | GitHub Actions | Automated build and testing |
| E2E Testing | Playwright | Browser automation |
| Version Control | Git & GitHub | Source code management |

---

## System Architecture

```mermaid
flowchart TD
    A["Sender Browser"]
    B["Receiver Browser"]

    subgraph Server["BeamP2P Infrastructure"]
        C["Nginx Reverse Proxy"]
        D["Go Signaling Server"]
        E["In-Memory Room Manager"]

        C -->|WebSocket| D
        D --> E
    end

    F["STUN Server"]

    A -->|HTTP / WebSocket| C
    B -->|HTTP / WebSocket| C

    A -.->|ICE Discovery| F
    B -.->|ICE Discovery| F

    A <-->|WebRTC DataChannel| B
```

### Architecture Components

#### Frontend

The frontend handles user interactions, room creation, peer verification, WebRTC negotiation, file selection, transfer progress, and file downloads.

#### Signaling Server

The Go backend coordinates communication between peers.

Its responsibilities include:

- Creating temporary rooms
- Managing room membership
- Relaying SDP offers and answers
- Relaying ICE candidates
- Enforcing connection policies
- Cleaning up expired sessions

File contents are never uploaded to the signaling server.

#### STUN Server

STUN helps browsers discover network addresses that may allow direct peer-to-peer communication across NAT environments.

#### WebRTC DataChannel

After successful negotiation, browsers establish a DataChannel for direct communication.

File metadata, transfer control messages, and binary chunks are exchanged through this channel.

---

## How It Works

### 1. Room Creation

The sender selects a file and requests a temporary room.

The signaling server generates a six-digit room code.

### 2. Peer Pairing

The receiver joins the room using a room code or QR link.

### 3. WebRTC Negotiation

Both browsers exchange connection information through the signaling server.

This process includes:

- SDP Offer
- SDP Answer
- ICE Candidates
- Connectivity checks

### 4. Peer Verification

Both browsers generate verification codes based on the negotiated connection fingerprints.

Users compare these codes through a trusted communication channel before proceeding.

### 5. File Approval

The receiver reviews the incoming file information and chooses whether to accept or reject the transfer.

### 6. File Transfer

The sender divides the file into smaller binary chunks.

Each chunk is transmitted through the WebRTC DataChannel with backpressure management.

### 7. Download

The receiver reconstructs the file and provides a download action after successful transfer completion.

### Transfer Sequence

```mermaid
sequenceDiagram
    participant A as Sender
    participant S as Signaling Server
    participant B as Receiver

    A->>S: Create room
    S-->>A: Room code

    B->>S: Join room
    S-->>A: Peer joined

    A->>S: SDP Offer
    S->>B: SDP Offer

    B->>S: SDP Answer
    S->>A: SDP Answer

    A->>S: ICE Candidates
    S->>B: ICE Candidates

    B->>S: ICE Candidates
    S->>A: ICE Candidates

    Note over A,B: WebRTC DataChannel established

    A<<->>B: Peer verification and confirmation

    A->>B: File metadata
    B-->>A: Accept transfer

    loop File chunks
        A->>B: Binary data
        B-->>A: Progress update
    end

    A->>B: Transfer finished
    B-->>A: Completion confirmation

    Note over B: Save received file
```

---

## Getting Started

### Prerequisites

For Docker-based execution:

- Git
- Docker Desktop or Docker Engine
- Docker Compose v2

For native development:

- Go 1.27.4 or compatible
- Node.js 22
- npm
- Modern WebRTC-compatible browser

### Clone the Repository

```bash
git clone https://github.com/azzam528/BeamP2P.git
cd BeamP2P
```

### Quick Start with Docker

```bash
docker compose up --build -d
```

Check container status.

```bash
docker compose ps
```

Open the application.

| Service | URL |
|---|---|
| Application | http://127.0.0.1:8081 |
| Health Check | http://127.0.0.1:8081/healthz |

Expected health response:

```json
{
  "status": "ok"
}
```

### Try Your First Transfer

1. Open the application in two browser tabs.
2. Select a file in the first tab.
3. Create a room.
4. Enter the room code in the second tab.
5. Compare the verification codes.
6. Confirm the connection if both codes match.
7. Accept the incoming file.
8. Wait for transfer completion.
9. Download the received file.

---

## Local Development

Run the backend and frontend in separate terminals from the repository root.

### Backend

Install Go dependencies.

```bash
go -C server mod download
```

Start the signaling server.

```bash
go -C server run ./cmd/server
```

The backend listens on:

```text
http://127.0.0.1:8080
```

### Frontend

Install dependencies.

```bash
npm --prefix client ci
```

Start the Vite development server.

```bash
npm --prefix client run dev
```

Open:

```text
http://127.0.0.1:5173
```

### Available Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/healthz` | Backend health check |
| GET | `/ws` | WebSocket upgrade endpoint |

---

## Docker Deployment

BeamP2P uses a multi-container architecture managed by Docker Compose.

```mermaid
flowchart TD
    A["Browser"]
    B["Host Port 8081"]

    subgraph Docker["Docker Bridge Network"]
        C["Frontend Container - Nginx"]
        D["Backend Container - Go"]

        C -->|backend:8080| D
    end

    A --> B
    B --> C
```

### Container Services

| Service | Runtime | Internal Port | Host Port |
|---|---|---|---|
| frontend | Nginx | 80 | 8081 |
| backend | Go / Alpine Linux | 8080 | Internal only |

The backend is accessible through the Docker network and is not directly published to the host.

### Common Docker Commands

Build and start services.

```bash
docker compose up --build -d
```

View running containers.

```bash
docker compose ps
```

View application logs.

```bash
docker compose logs -f
```

View backend logs.

```bash
docker compose logs -f backend
```

View frontend logs.

```bash
docker compose logs -f frontend
```

Monitor resource usage.

```bash
docker stats
```

Access the backend container.

```bash
docker compose exec backend sh
```

Access the frontend container.

```bash
docker compose exec frontend sh
```

Restart services.

```bash
docker compose restart
```

Stop and remove the Compose stack.

```bash
docker compose down
```

### Docker Build Strategy

Both services use multi-stage builds.

| Service | Build Stage | Runtime Stage |
|---|---|---|
| Backend | Go compiler | Alpine Linux |
| Frontend | Node.js | Nginx Alpine |

This approach separates build dependencies from runtime dependencies and reduces the final image footprint.

---

## Environment Variables

### Backend

| Variable | Default / Example | Description |
|---|---|---|
| `BEAM_ADDR` | `127.0.0.1:8080` | Native server listening address |
| `BEAM_ALLOWED_ORIGINS` | `http://localhost:8081` | Allowed WebSocket origins |
| `BEAM_TRUSTED_PROXY` | Unset | Trusted reverse proxy IP |

Docker Compose configures the backend to listen on `0.0.0.0:8080` inside its container.

### Frontend

| Variable | Default / Example | Description |
|---|---|---|
| `VITE_WS_URL` | Automatic | WebSocket signaling URL |
| `VITE_STUN_URL` | `stun:stun.l.google.com:19302` | STUN server |
| `VITE_MOCK_MODE` | `false` | Enable UI simulation |

### Testing

| Variable | Default | Description |
|---|---|---|
| `E2E_BASE_URL` | `http://127.0.0.1:8081` | Playwright target application |

> Vite environment variables are embedded during the frontend build process. Never place secrets in `VITE_*` variables.

---

## Project Structure

```text
BeamP2P/
├── .github/
│   └── workflows/
│       └── ci.yml
│
├── client/
│   ├── e2e/
│   ├── src/
│   │   ├── app/
│   │   ├── config/
│   │   ├── mock/
│   │   ├── session/
│   │   ├── transfer/
│   │   ├── transport/
│   │   └── ui/
│   ├── tests/
│   ├── Dockerfile
│   ├── .dockerignore
│   ├── nginx.conf
│   ├── package.json
│   ├── playwright.config.ts
│   ├── tsconfig.json
│   └── vite.config.ts
│
├── server/
│   ├── cmd/
│   │   └── server/
│   │       └── main.go
│   ├── internal/
│   │   ├── handler/
│   │   ├── room/
│   │   └── websocket/
│   ├── Dockerfile
│   ├── .dockerignore
│   ├── go.mod
│   └── go.sum
│
├── docs/
│   ├── docker/
│   ├── learning/
│   ├── security/
│   └── testing/
│
├── compose.yaml
├── PRD.md
└── README.md
```

### Frontend Modules

| Directory | Responsibility |
|---|---|
| `app/` | Application controller and orchestration |
| `config/` | Configuration and protocol constants |
| `mock/` | UI simulation |
| `session/` | Session state management |
| `transfer/` | File transfer engine and metadata |
| `transport/` | WebSocket and WebRTC communication |
| `ui/` | User interface and rendering |
| `e2e/` | Browser automation tests |

### Backend Modules

| Directory | Responsibility |
|---|---|
| `cmd/server/` | Application entry point |
| `internal/handler/` | HTTP request handlers |
| `internal/room/` | Room lifecycle management |
| `internal/websocket/` | Signaling and WebSocket communication |

---

## Testing

BeamP2P includes multiple testing layers to validate application behavior, reliability, and security.

### Backend Testing

Run Go tests.

```bash
go -C server test ./...
```

Run static analysis.

```bash
go -C server vet ./...
```

Run tests with race detection on supported environments.

```bash
go -C server test -race ./...
```

Run tests with coverage reporting.

```bash
go -C server test -cover ./...
```

### Frontend Testing

Install dependencies.

```bash
npm --prefix client ci
```

Run automated tests.

```bash
npm --prefix client test
```

Run TypeScript type checking.

```bash
npm --prefix client run typecheck
```

Build the production application.

```bash
npm --prefix client run build
```

### End-to-End Testing

BeamP2P uses Playwright to simulate real browser interactions through isolated Chromium browser contexts.

The E2E suite covers:

- Application availability
- Room creation
- Room pairing
- WebRTC connection establishment
- Peer verification
- File approval and rejection
- Successful file transfers
- Chunk boundary conditions
- Transfer cancellation
- Invalid room input
- Session reset
- Download integrity verification using SHA-256

Start the application.

```bash
docker compose up --build -d
```

Install Playwright dependencies and Chromium.

```bash
cd client
npm ci
npx playwright install chromium
```

Run the core E2E suite.

```bash
npm run test:e2e
```

Watch browser automation.

```bash
npm run test:e2e:headed
```

Run tests in debug mode.

```bash
npm run test:e2e:debug
```

Run extended transfer tests.

```bash
npm run test:e2e:extended
```

Open the HTML test report.

```bash
npm run test:e2e:report
```

The E2E suite verifies downloaded files by comparing their SHA-256 hashes against generated source files.

This integrity check is performed by the testing suite.

---

## Continuous Integration

BeamP2P uses GitHub Actions to automate code validation.

### Current CI Pipeline

```mermaid
flowchart TD
    A["Push / Pull Request"] --> B["GitHub Actions"]

    B --> C["Backend CI"]
    B --> D["Frontend CI"]

    C --> E["Go Dependency Verification"]
    E --> F["Go Vet"]
    F --> G["Race Detection Tests"]
    G --> H["Backend Build"]

    D --> I["npm ci"]
    I --> J["TypeScript Type Check"]
    J --> K["Frontend Tests"]
    K --> L["Production Build"]

    H --> M["CI Result"]
    L --> M
```

### Automated Checks

| Check | Implementation |
|---|---|
| Go dependency verification | `go mod verify` |
| Go static analysis | `go vet` |
| Go race detection | `go test -race` |
| Backend compilation | `go build` |
| Dependency installation | `npm ci` |
| TypeScript validation | `npm run typecheck` |
| Frontend automated tests | `npm test` |
| Production build | `npm run build` |

Docker integration testing and Playwright execution are available for local validation and planned for integration into the CI workflow.

- [GitHub Actions](https://github.com/azzam528/BeamP2P/actions)
- [CI Workflow](.github/workflows/ci.yml)
- [CI Documentation](docs/ci-pipeline.md)

---

## Security

BeamP2P implements multiple defensive controls across the browser and signaling server.

### Transport Security

WebRTC DataChannels use DTLS to encrypt data transmitted between peers.

### Peer Verification

Users compare verification codes derived from the negotiated connection fingerprints.

The room code identifies a temporary room. Users should independently compare verification codes to confirm that they are communicating with the intended peer.

### Backend Security

- WebSocket origin restrictions
- Rate limiting
- Message size restrictions
- Runtime input validation
- Room expiration
- Resource cleanup
- Security-conscious logging

### Frontend Security

- Runtime protocol validation
- File metadata validation
- Filename sanitization
- Safe DOM rendering
- Explicit download actions
- Blob URL lifecycle management
- HTTP security headers through Nginx

### Privacy Considerations

- Transferred files are not stored on the signaling server.
- Temporary signaling information is processed by the backend.
- Peers may discover each other's network addresses.
- STUN infrastructure can observe network connection metadata.
- Users should only accept files from trusted senders.

See the security documentation for implementation details and limitations.

---

## Networking

### Protocols and Technologies

| Technology | Purpose |
|---|---|
| HTTP | Application delivery and health checks |
| WebSocket | Signaling communication |
| WebRTC | Peer connection establishment |
| ICE | Connectivity negotiation |
| STUN | Network address discovery |
| DTLS | Transport encryption |
| SCTP | DataChannel transport |
| Docker Bridge | Container communication |
| Docker DNS | Internal service discovery |

### Transfer Configuration

| Parameter | Value |
|---|---|
| DataChannel label | `beam-v1` |
| Chunk size | 16 KiB |
| High watermark | 1 MiB |
| Low watermark | 256 KiB |
| Maximum sender file size | 512 MiB |
| Maximum desktop receiver file size | 512 MiB |
| Maximum mobile receiver file size | 64 MiB |
| Room code length | 6 digits |

These values represent configured application limits. Actual transfer capacity depends on browser memory, device resources, and network conditions.

### Current Limitations

- Some restrictive NAT and firewall environments may prevent direct connections.
- TURN relay support is planned.
- Transfers currently support one file per session.
- Interrupted transfers must restart from the beginning.
- Receiver memory availability limits file handling.
- Temporary rooms are stored in a single Go process.
- The default Docker configuration only exposes the application to localhost.
- Local Compose clients currently share a backend rate-limit identity through Nginx.
- Public deployment requires additional HTTPS, WSS, and reverse proxy configuration.

### WebRTC Diagnostics

For Chromium-based browsers, open:

```text
chrome://webrtc-internals
```

This tool can help inspect:

- ICE connection state
- Selected candidate pairs
- DataChannel state
- DTLS connection state
- Network statistics
- Bytes sent and received
- Round-trip time

---

## Troubleshooting

### Docker containers fail to start

```bash
docker compose config
docker compose ps
docker compose logs
```

### Backend is unavailable

```bash
docker compose logs backend
```

Check:

```text
http://127.0.0.1:8081/healthz
```

### Nginx returns 502 Bad Gateway

Verify backend availability from the frontend container.

```bash
docker compose exec frontend wget -qO- http://backend:8080/healthz
```

Validate the Nginx configuration.

```bash
docker compose exec frontend nginx -t
```

### WebSocket connection fails

Check the following:

- Backend container health
- Browser origin configuration
- WebSocket URL
- Nginx upgrade headers
- Browser Developer Tools
- Backend logs

### WebRTC connection fails

Check the following:

- Network connectivity
- ICE candidate availability
- STUN server accessibility
- NAT restrictions
- Firewall configuration

### Application cannot be accessed from another device

The default Docker configuration binds the frontend to `127.0.0.1:8081`.

This address is accessible only from the machine running Docker.

Cross-device testing requires an appropriate network-accessible deployment, allowed origins, and secure browser connectivity.

---

## Roadmap

### Application Development

- [x] Go backend foundation
- [x] WebSocket communication
- [x] Temporary room management
- [x] Frontend application
- [x] WebRTC signaling
- [x] Peer verification
- [x] File approval
- [x] Binary file transfer
- [x] Transfer progress and metrics
- [x] Backpressure management
- [x] Error handling and cancellation
- [x] Security hardening

### DevOps & Automation

- [x] GitHub Actions CI
- [x] Docker multi-stage builds
- [x] Docker Compose
- [x] Nginx reverse proxy
- [x] Container healthchecks
- [x] Playwright E2E test implementation
- [ ] Automated Docker integration testing in CI
- [ ] Playwright execution in CI
- [ ] Container vulnerability scanning
- [ ] Dependency security scanning
- [ ] Secret scanning
- [ ] GitHub Container Registry
- [ ] Continuous Deployment
- [ ] HTTPS and TLS deployment
- [ ] Automated deployment rollback

### Infrastructure & Observability

- [ ] Prometheus metrics
- [ ] Grafana dashboards
- [ ] Centralized logging
- [ ] Infrastructure as Code
- [ ] Terraform provisioning
- [ ] Ansible configuration management
- [ ] Performance benchmarking
- [ ] TURN server deployment

### Future Product Features

- [ ] Multiple file transfers
- [ ] Folder transfers
- [ ] Clipboard sharing
- [ ] Network diagnostics dashboard
- [ ] Transfer pause and resume
- [ ] In-application file integrity verification
- [ ] Progressive Web App support
- [ ] Bidirectional transfers

---

## Documentation

The project includes technical documentation and beginner-friendly learning materials written in Bahasa Indonesia.

### Product

- [Product Requirements Document](PRD.md)

### WebRTC and File Transfer

- [Backend Signaling](docs/learning/05a-backend-signaling.md)
- [Frontend WebRTC](docs/learning/05b-frontend-webrtc.md)
- [Signaling Detachment](docs/learning/06a-signaling-detachment.md)
- [Peer Verification](docs/learning/06b-peer-verification.md)
- [File Transfer Engine](docs/learning/07a-file-transfer-engine.md)
- [File Transfer UI](docs/learning/07b-file-transfer-ui.md)
- [Transfer Reliability](docs/learning/08a-transfer-reliability.md)
- [Transfer Experience](docs/learning/08b-transfer-experience.md)

### Security

- [Backend Security](docs/security/backend-security.md)
- [Client Security](docs/security/client-security.md)
- [Backend Security Learning Guide](docs/learning/09a-backend-security.md)
- [Client Security Learning Guide](docs/learning/09b-client-security.md)

### Docker and Infrastructure

- [Backend Docker Guide](docs/docker/backend.md)
- [Frontend Docker Guide](docs/docker/frontend.md)
- [Docker Compose Guide](docs/docker/compose.md)
- [Backend Docker Learning Guide](docs/learning/11a-backend-docker.md)
- [Frontend Docker Learning Guide](docs/learning/11b-frontend-docker.md)
- [Docker Networking](docs/learning/11c-docker-networking.md)

### Testing and CI

- [CI Pipeline](docs/ci-pipeline.md)
- [End-to-End Testing](docs/testing/e2e.md)
- [Playwright Learning Guide](docs/learning/12b-playwright.md)

---

## Project Goals

BeamP2P is an engineering and learning project focused on building practical experience in:

- Backend engineering with Go
- Frontend development with TypeScript
- Real-time communication
- Computer networking
- WebRTC and peer-to-peer systems
- Application security
- Linux administration
- Docker and container networking
- DevOps and DevSecOps
- CI/CD automation
- Infrastructure management
- System observability

The long-term goal is to build a reliable, privacy-conscious, and maintainable peer-to-peer file transfer platform while documenting the engineering decisions behind it.

---

## Author

**Muhamad Abdulloh Azzam**

- GitHub: [@azzam528](https://github.com/azzam528)
- Repository: [BeamP2P](https://github.com/azzam528/BeamP2P)

---

<p align="center">
  Built with Go, TypeScript, WebRTC, Docker, and a curiosity for how systems work.
</p>
