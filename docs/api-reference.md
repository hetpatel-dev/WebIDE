# API and configuration reference

This reference documents the HTTP endpoints, WebSocket protocol, database models, and environment variables implemented in `backend/`.

## Base URLs (Docker Compose)

- Frontend proxy origin: `http://localhost:3000`
- Backend API origin: `http://localhost:5000`
- WebSocket terminal endpoint: `ws://localhost:3000/ws/terminal` (or `ws://localhost:5000/ws/terminal`)

---

## Health check

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | No | Returns `200` with `{"status":"OK","message":"Web IDE backend running"}`. |

---

## Auth and user endpoints (`/api/v1`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/register` | No | Validates `name`, `email`, and strong `password`, caches pending signup in Redis (`300s`), and sends a 6-digit OTP email. |
| `POST` | `/api/v1/verify-register` | No | Verifies signup OTP, creates the `User` in MongoDB, and sets `accessToken` and `refreshToken` cookies. |
| `POST` | `/api/v1/login` | No | Verifies credentials, stores a 6-digit login OTP in Redis (`300s`), and emails it. |
| `POST` | `/api/v1/verify` | No | Verifies login OTP and issues `accessToken` and `refreshToken` cookies. |
| `POST` | `/api/v1/refresh` | Cookie | Verifies `refreshToken` against Redis (`refresh_token:<id>`) and issues a fresh `accessToken` cookie. |
| `POST` | `/api/v1/logout` | Yes | Revokes refresh token and user cache in Redis and clears auth cookies. |
| `GET` | `/api/v1/me` | Yes | Returns the authenticated user (cached in Redis under `user:<id>` for `3600s`). |
| `PUT` | `/api/v1/profile` | Yes | Updates `name`, `bio`, `avatar`, and `socialLinks` (`github`, `linkedin`, `twitter`). |
| `PUT` | `/api/v1/settings` | Yes | Merges IDE editor and layout preferences into `user.settings` and updates Redis cache. |
| `PUT` | `/api/v1/change-password` | Yes | Verifies `oldPassword`, stores hashed `newPassword`, and invalidates user cache. |
| `POST` | `/api/v1/forgot-password` | No | Sends a 6-digit reset OTP (`15m` TTL in Redis). |
| `POST` | `/api/v1/verify-reset-otp` | No | Validates password reset OTP without consuming it. |
| `POST` | `/api/v1/reset-password` | No | Validates strong `password` and reset OTP, updates password, and revokes refresh token. |
| `DELETE` | `/api/v1/account` | Yes | Deletes all user projects, deletes the user document, clears Redis cache, and clears cookies. |

---

## Project, filesystem, and execution endpoints (`/api/projects`)

All routes under `/api/projects` require authentication (`isAuth`) and verify project ownership.

### Projects

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/projects` | Lists projects owned by the current user. |
| `POST` | `/api/projects` | Creates a project (`name`, `language`, optional `description`) and writes starter template files. |
| `GET` | `/api/projects/:projectId` | Fetches metadata for a single project. |
| `PATCH` | `/api/projects/:projectId` | Updates project `name`, `description`, or `entryPoint`. |
| `DELETE` | `/api/projects/:projectId` | Permanently deletes the project record and its directory on disk. |
| `PATCH` | `/api/projects/:projectId/star` | Toggles `isStarred`. |
| `PATCH` | `/api/projects/:projectId/trash` | Soft-deletes a project (`isTrashed: true`). |
| `PATCH` | `/api/projects/:projectId/restore` | Restores a trashed project (`isTrashed: false`). |

### Filesystem

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/projects/:projectId/tree` | Recursively lists folders and files inside the project directory. |
| `GET` | `/api/projects/:projectId/file?path=<relPath>` | Reads UTF-8 contents of a file. |
| `POST` | `/api/projects/:projectId/file` | Creates a file (max `5 MB`). |
| `PUT` | `/api/projects/:projectId/file` | Updates file contents (max `5 MB`). |
| `POST` | `/api/projects/:projectId/folder` | Creates a folder recursively. |
| `PUT` | `/api/projects/:projectId/rename` | Renames or moves `oldPath` to `newPath`. |
| `PUT` | `/api/projects/:projectId/move` | Moves `oldPath` to `newPath`. |
| `DELETE` | `/api/projects/:projectId/path` | Deletes a file or folder recursively. |

### Execution and interactive sessions

| Method | Path | Rate limit | Description |
|---|---|---|---|
| `POST` | `/api/projects/:projectId/execute` | `10` / min | Runs `project.entryPoint` in an isolated stateless container and persists a `Job` record. |
| `GET` | `/api/projects/:projectId/jobs` | None | Lists execution job history for the project. |
| `GET` | `/api/projects/:projectId/jobs/:jobId` | None | Returns a single `Job` record. |
| `POST` | `/api/projects/:projectId/session/start` | `5` / min | Creates or reuses a persistent Docker session container (max `3` active per user, `30m` TTL). |
| `POST` | `/api/projects/:projectId/session/stop` | None | Stops and removes the project session container and clears its Redis key. |

---

## Terminal WebSocket protocol (`/ws/terminal`)

### Connection

- **Query parameters**: `projectId`, `cols` (default `80`, minimum `10`), `rows` (default `24`, minimum `10`).
- **Authentication**: Reads `accessToken` from the `Cookie` header and verifies `Origin` against `ALLOWED_ORIGINS` or default origins (`http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:3000`, `http://127.0.0.1:3000`, plus `FRONTEND_URL`).
- **Prerequisite**: `POST /api/projects/:projectId/session/start` must create the active Redis session before upgrading.

### Client-to-server messages

- **Resize**: `{"type":"resize","cols":120,"rows":32}`
- **Heartbeat**: `{"type":"heartbeat"}` (refreshes the `30m` Redis TTL)
- **Raw terminal input**: Any non-JSON string or binary payload writes directly to container stdin and refreshes the Redis TTL.

### Server-to-client messages

- **Binary / terminal bytes**: Clean stdout and stderr output from the demultiplexed container `bash` TTY.
- **Tree update event**: `{"type":"treeUpdate"}` pushed after `chokidar` detects filesystem changes in the project folder (`500ms` debounce).

---

## MongoDB models

| Model | Key fields | Source |
|---|---|---|
| `User` | `name`, `email` (unique), `password` (bcrypt), `role`, `avatar`, `bio`, `socialLinks`, `settings` (Monaco theme, font, tabs, autoSave, formatOnSave, formatBeforeRun) | `backend/src/models/User.js` |
| `Project` | `owner` (`ObjectId`), `name`, `description`, `language` (`javascript`, `python`, `java`, `cpp`, `c`), `entryPoint`, `visibility`, `isStarred`, `isTrashed` | `backend/src/models/Project.js` |
| `Job` | `_id` (string), `projectId`, `createdBy`, `language`, `entryFile`, `status` (`pending`, `running`, `completed`, `failed`, `cancelled`), `output`, `error`, `executionTime`, `exitCode`, `startedAt`, `completedAt` | `backend/src/models/Job.js` |

---

## Environment variables

| Variable | Component | Default / example | Purpose |
|---|---|---|---|
| `PORT` | Backend | `5000` | Express HTTP and WebSocket port (falls back to `5001` on `EADDRINUSE`). |
| `NODE_ENV` | Backend | `development` | Controls secure cookie flags (`secure` and `sameSite: "none"` in production). |
| `MONGO_URI` | Backend | `mongodb://mongodb:27017/neweditor` | MongoDB connection string. |
| `REDIS_URL` | Backend | `redis://redis:6379` | Redis URL. When set and non-empty, takes precedence over `REDIS_HOST` and `REDIS_PORT`. |
| `REDIS_HOST` | Backend | `redis` | Redis hostname fallback when `REDIS_URL` is unset. |
| `REDIS_PORT` | Backend | `6379` | Redis port fallback when `REDIS_URL` is unset. |
| `BASE_PROJECT_PATH` | Backend | `./storage/projects` | Directory where project workspaces are stored inside the backend process. |
| `HOST_PROJECT_PATH` | Backend | Optional | Explicit host path override for sibling container bind mounts. Auto-detected on Linux Docker containers when unset. |
| `FRONTEND_URL` | Backend | `http://localhost:3000` | Added to allowed WebSocket origins. |
| `ALLOWED_ORIGINS` | Backend | Optional | Comma-separated list replacing default WebSocket allowed origins. |
| `JWT_SECRET` | Backend | Required | Secret used to sign and verify `accessToken`. |
| `REFRESH_SECRET` | Backend | Required | Secret used to sign and verify `refreshToken`. |
| `SMTP_USER` | Backend | Required for auth | Gmail address used by Nodemailer. |
| `SMTP_PASSWORD` | Backend | Required for auth | Gmail App Password used by Nodemailer. |
| `VITE_API_URL` | Frontend | `http://localhost:5000` | Environment variable passed to the frontend container. |
