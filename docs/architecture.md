# System architecture

WebIDE splits editing, persistence, and untrusted code execution across four Docker Compose services plus per-project runtime containers spawned through the host Docker socket.

## Service topology

```mermaid
flowchart LR
	Browser["Browser (localhost:3000)"] --> Frontend["webide-frontend (Vite :5173)"]
	Frontend -->|"/api HTTP proxy"| Backend["webide-backend (Express :5000)"]
	Frontend -->|"/ws WebSocket proxy"| Backend
	Backend --> Mongo["webide-mongodb (:27017)"]
	Backend --> Redis["webide-redis (:6379)"]
	Backend -->|"dockerode & docker CLI (/var/run/docker.sock)"| Runtime["Runtime Containers (node, python, gcc, java)"]
```

- **`webide-frontend`** serves the React and Monaco UI on host port `3000` (container port `5173`) and proxies `/api` and `/ws` requests to `backend:5000`.
- **`webide-backend`** runs Express 5 and `ws`, waiting on `mongodb` and `redis` health checks before listening on port `5000`. It verifies and pulls required runtime images in the background so API traffic is not blocked during cold starts.
- **`webide-mongodb`** stores `User`, `Project`, and `Job` documents.
- **`webide-redis`** stores OTP codes, `User` profile caches, refresh token allowlists, rate-limit counters, and active terminal session metadata.

## Code execution paths

WebIDE supports two container execution modes.

### Stateless job execution

Clicking the stateless execute endpoint (`POST /api/projects/:projectId/execute`) creates a `Job` record in MongoDB, resolves the host project path, and spawns an isolated `docker run --rm` process via `backend/src/services/execution.service.js`. Standard output, standard error, exit code, and execution duration are saved back to the `Job` document.

### Persistent interactive terminal sessions

```mermaid
sequenceDiagram
	participant UI as ProjectTerminal (xterm.js)
	participant API as POST /session/start
	participant WS as WebSocket (/ws/terminal)
	participant Redis as Redis
	participant Docker as Runtime Container

	UI->>API: Request session start
	API->>Redis: Check active_sessions & existing session
	API->>Docker: Create & start sleeping container
	API->>Redis: Store containerId (30m TTL)
	API-->>UI: Return session metadata
	UI->>WS: Upgrade with accessToken cookie
	WS->>Docker: docker exec bash --rcfile /tmp/.ide_bashrc -i
	WS->>WS: Demux stdout & stderr via PassThrough
	UI<<->>WS: Bidirectional terminal bytes, resize, heartbeat
```

1. **Session creation (`backend/src/services/session.service.js`)**: Enforces a ceiling of `3` active sessions per user, prunes expired entries, creates a `sleep infinity` container mounting the project workspace at `/workspace`, and stores `containerId` in Redis with a `1800` second (`30` minute) TTL.
2. **Stream attachment (`backend/src/ws/terminal.ws.js`)**: Authenticates the `accessToken` cookie and `Origin` header, attaches or re-attaches to an in-memory `execInstance` stream per `userId:projectId`, demultiplexes Docker stream headers, and resets the Redis session TTL on input and `heartbeat` messages.
3. **Filesystem sync (`backend/src/services/watcher.service.js`)**: Watches the project folder with `chokidar` and pushes `{ "type": "treeUpdate" }` events over the WebSocket so file changes made from the terminal appear in the IDE file tree and open unedited tabs.
4. **Orphan cleanup (`backend/src/services/session-cleanup.service.js`)**: Runs every `60` seconds, lists containers carrying the `sessionKey` label, checks whether that key still exists in Redis, and force-removes expired containers.

## Docker-out-of-Docker bind-mount resolution

Because `webide-backend` runs inside a container and talks to the host Docker daemon over `/var/run/docker.sock`, passing a container-internal path such as `/app/backend/storage/projects/<userId>/<projectId>` to `docker run -v` or `docker.createContainer` fails on the host daemon.

`resolveHostProjectRoot` in `backend/src/utils/projectPath.js` solves this with one shared path boundary:

1. Computes `projectRoot` relative to `BASE_DIR` and rejects directory traversal outside `BASE_DIR`.
2. Uses `HOST_PROJECT_PATH` if explicitly configured in the environment.
3. On Linux containers without `HOST_PROJECT_PATH`, inspects its own container (`docker.getContainer(os.hostname()).inspect()`) once via a memoized promise, finds the longest bind mount in `Mounts` matching `BASE_DIR`, and maps the relative project path onto `mount.Source` (handling Windows drive paths and POSIX paths).
4. Falls back to `projectRoot` when running directly on a host outside Docker.

## Security model

| Boundary | Control |
|---|---|
| Authentication | Dual `httpOnly` JWT cookies (`accessToken` 4h, `refreshToken` 7d), bcrypt password hashes, email OTP verification for signup, login, and password reset, and Redis refresh-token revocation. |
| API hardening | `helmet` headers, `zod` schema validation, `mongo-sanitize`, and Redis-backed rate limiting on auth, execution (`10` per min), and session start (`5` per min). |
| WebSocket upgrade | Validates `Origin` against allowed frontend origins and verifies `accessToken` before registering listeners or starting `chokidar` watchers. |
| Filesystem isolation | Resolves every file, folder, rename, move, and delete path inside `BASE_DIR/<userId>/<projectId>` and rejects paths exceeding `5 MB` or escaping the project root. |
| Stateless runner sandbox | `--network=none`, `--read-only`, `--tmpfs /tmp`, `--memory=256m`, `--cpus=0.5`, `--pids-limit=64`, `--security-opt no-new-privileges`, `--user 1000:1000`. |
| Session container limits | `2 GiB` memory limit, `1` CPU (`NanoCPUs: 1e9`), `256` PID limit, `no-new-privileges`, and non-root UID (`1000:1000` when host UID is `0` or `-1`). |

## Known limitations and tradeoffs

- **Docker socket access**: Mounting `/var/run/docker.sock` gives the backend container control over the host Docker daemon. Production deployments should isolate the daemon with a rootless Docker host, Docker socket proxy, or dedicated runner VM.
- **Synchronous OTP email**: `registerUser`, `loginUser`, and `forgotPassword` call `transport.verify()` and `sendMail()` synchronously, so valid Gmail SMTP credentials are required for auth flows to return `200`.
- **Single-node session state**: `activeStreams` and `projectClients` maps live in backend process memory (`backend/src/ws/terminal.ws.js`), assuming a single backend instance.
