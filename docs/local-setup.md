# Local setup guide

Use this guide to run WebIDE locally with Docker Compose or directly on your host machine.

## Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop) running on Windows, macOS, or Linux.
- A Google account with **2-Step Verification** enabled if you want real OTP email delivery for signup, login, and password reset.

Verify Docker is running:

```bash
docker --version
docker compose version
docker info
```

## Configure Gmail SMTP for authentication

Authentication routes (`POST /api/v1/register`, `POST /api/v1/login`, and `POST /api/v1/forgot-password`) verify SMTP credentials against `smtp.gmail.com` on port `587`. Standard Gmail passwords fail with `535-5.7.8 BadCredentials`.

1. Enable **2-Step Verification** in [Google Account Security](https://myaccount.google.com/security).
2. Open [Google App Passwords](https://myaccount.google.com/apppasswords), create an app password named `WebIDE`, and remove spaces from the generated 16-character string.
3. Update `backend/.env`:
   ```env
   SMTP_USER=your-email@gmail.com
   SMTP_PASSWORD=your16charapppassword
   ```

## Run with Docker Compose

1. Start all services in the background:
   ```bash
   docker compose up -d
   ```
   Wait until `webide-mongodb`, `webide-redis`, and `webide-backend` report `healthy` in `docker compose ps`.
   On the first boot, `webide-backend` pulls the four runtime images (`node:24`, `python:3.15-rc`, `gcc:latest`, and `eclipse-temurin:25-jdk`) in the background. You can pre-pull them manually if you want immediate code execution on first use:
   ```bash
   docker pull node:24
   docker pull python:3.15-rc
   docker pull gcc:latest
   docker pull eclipse-temurin:25-jdk
   ```
2. Verify service health:
   ```bash
   docker compose ps
   curl http://localhost:5000/health
   ```
3. Open `http://localhost:3000` in your browser.

### Common Docker Compose commands

| Command | Action |
|---|---|
| `docker compose up -d --build` | Rebuild backend and frontend images and start services |
| `docker compose restart backend` | Reload `backend/.env` changes into the backend container |
| `docker compose logs -f backend` | Stream backend request, Docker image, and `[DEV ONLY]` OTP logs |
| `docker compose down` | Stop and remove containers while keeping database volumes |
| `docker compose down -v` | Stop containers and delete MongoDB and Redis data volumes |

## Run backend and frontend on the host (optional)

If you prefer running Node.js and Vite directly on your host while keeping MongoDB and Redis in Docker:

1. Start only the database and cache containers:
   ```bash
   docker compose up -d mongodb redis
   ```
2. Ensure `backend/.env` points to localhost and port `5000`:
   ```env
   PORT=5000
   MONGO_URI=mongodb://127.0.0.1:27017/webide
   REDIS_HOST=127.0.0.1
   REDIS_PORT=6379
   BASE_PROJECT_PATH=./storage/projects
   FRONTEND_URL=http://localhost:5173
   ```
3. In `frontend/vite.config.js`, change the `/api` and `/ws` proxy targets from `backend:5000` to `localhost:5000`.
4. Start both servers in separate terminals:
   ```bash
   cd backend && npm install && npm run dev
   ```
   ```bash
   cd frontend && npm install && npm run dev
   ```
5. Open `http://localhost:5173`.

## Troubleshooting

- **Registration or login returns `500` with `535-5.7.8 BadCredentials`**: Replace `SMTP_PASSWORD` in `backend/.env` with a valid 16-character Gmail App Password and run `docker compose restart backend`.
- **Frontend returns `500` on `/api/*` right after startup**: Check `docker compose ps` and `docker compose logs backend` to verify `webide-backend` is `healthy`.
- **Language execution fails on the very first run**: The background image pull for that language may still be running. Check `docker compose logs backend` for `Docker image verification complete` or run `docker pull` for the target image.
