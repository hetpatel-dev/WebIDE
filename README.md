# WebIDE

WebIDE is a containerized browser IDE that runs user code inside isolated Docker containers and streams an interactive Linux shell to the browser over WebSocket.

## Why this project stands out

- **Isolated code execution**: Runs JavaScript, Python, C, C++, and Java inside ephemeral Docker containers with `--network=none`, `--read-only` root filesystem, `--memory=256m`, `--cpus=0.5`, `--pids-limit=64`, `no-new-privileges`, and non-root UID `1000:1000`.
- **Persistent WebSocket terminals**: Attaches an interactive `xterm.js` terminal to a per-project container shell via `dockerode`, demultiplexing Docker exec streams, resizing TTY dimensions, and tracking live filesystem changes with `chokidar`.
- **Portable Docker-out-of-Docker mounts**: Inspects the backend container's own Docker mounts at runtime (`resolveHostProjectRoot` in `backend/src/utils/projectPath.js`) so sibling runtime containers mount the real host workspace path on Windows, macOS, and Linux.
- **Off-main-thread code formatting**: Runs Prettier (including `prettier-plugin-java`) inside a Web Worker (`frontend/src/services/formatter.worker.js`) and applies minimal diff edits (`fast-diff`) inside Monaco Editor.
- **Defense-in-depth auth and API controls**: Uses `httpOnly` JWT access and refresh cookies backed by Redis token revocation, email OTP verification, `zod` input validation, `mongo-sanitize`, `helmet`, Redis rate limiting, path-traversal checks, and WebSocket `Origin` checks.

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, Vite 7, Tailwind CSS 4, Monaco Editor (`@monaco-editor/react`), xterm.js 6 (`@xterm/xterm`), Prettier 3, `react-resizable-panels` |
| Backend | Node.js, Express 5, `ws` 8, `dockerode` 4, `chokidar` 5, `zod` 4, `nodemailer` 8 |
| Data and cache | MongoDB (`mongoose` 9), Redis (`ioredis` 5) |
| Runtime sandboxes | Docker Engine (`node:24`, `python:3.15-rc`, `gcc:latest`, `eclipse-temurin:25-jdk`) |

## Supported languages

| Language | Runtime image | Stateless timeout | Execution command |
|---|---|---|---|
| JavaScript | `node:24` | 10s | `node <entryPoint>` |
| Python | `python:3.15-rc` | 10s | `python <entryPoint>` |
| C | `gcc:latest` | 15s | `gcc <entryPoint> -o program && ./program` |
| C++ | `gcc:latest` | 15s | `g++ <entryPoint> -o program && ./program` |
| Java | `eclipse-temurin:25-jdk` | 25s | `javac <entryPoint> && java <MainClass>` |

## Quick start

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop) and verify the daemon is running:
   ```bash
   docker info
   ```
2. Set `SMTP_USER` and a Gmail App Password in `backend/.env` so registration and login OTP emails succeed.
3. Start all four services (`mongodb`, `redis`, `backend`, `frontend`):
   ```bash
   docker compose up -d
   ```
4. Open the application:
   - Frontend: `http://localhost:3000`
   - Backend health check: `http://localhost:5000/health`

For Gmail App Password instructions, local host setup, and troubleshooting, read [the local setup guide](docs/local-setup.md).

## Documentation

- [System architecture](docs/architecture.md): Container topology, terminal and execution data flows, Docker-out-of-Docker mount resolution, and security controls.
- [API and configuration reference](docs/api-reference.md): REST routes, WebSocket messages, MongoDB schemas, and environment variables.
- [Local setup guide](docs/local-setup.md): Prerequisites, Docker Compose workflow, Gmail SMTP setup, and host development setup.

## Repository layout

```text
WebIDE/
├── docker-compose.yml        # Orchestrates MongoDB, Redis, backend, and frontend
├── backend/
│   ├── Dockerfile
│   └── src/
│       ├── config/           # Env, Redis, Dockerode, JWT, Nodemailer, Zod schemas
│       ├── controllers/      # Auth, user profile, project CRUD, job execution
│       ├── middleware/       # JWT cookie auth, rate limiter, error handler
│       ├── models/           # Mongoose User, Project, and Job schemas
│       ├── routes/           # Express routers (/api/v1, /api/projects)
│       ├── services/         # Docker pulls, stateless runner, sessions, FS, watcher
│       ├── utils/            # Host bind-mount path resolver
│       └── ws/               # Terminal WebSocket server and stream multiplexer
├── frontend/
│   ├── Dockerfile
│   └── src/
│       ├── components/       # Monaco editor, FileTree, xterm.js ProjectTerminal, modals
│       ├── context/          # Auth state provider and Axios refresh interceptor
│       ├── pages/            # Home, Auth, Dashboard, IDEPage, Profile, Settings
│       ├── services/         # Prettier Web Worker formatting service
│       └── utils/            # Minimal text diff helper for Monaco edits
└── docs/                     # Architecture, API reference, and setup guides
```
