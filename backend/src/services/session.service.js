import docker from "../config/docker.js";
import redis from "../config/redis.js";
import { resolveHostProjectRoot } from "../utils/projectPath.js";
import {
  getImageForLanguage,
  IDE_BASHRC_PATH,
  resolveContainerUser,
} from "../config/runtime.js";

const SESSION_PREFIX = "session";
export const SESSION_TTL_SECONDS = 60 * 30;

function getSessionKey(userId, projectId) {
  return `${SESSION_PREFIX}:${userId}:${projectId}`;
}

class SessionService {
  async createSession({ userId, projectId, language, projectName }) {
    const key = getSessionKey(userId, projectId);

    const existingRaw = await redis.get(key);

    if (existingRaw) {
      const existing = JSON.parse(existingRaw);

      try {
        const container = docker.getContainer(existing.containerId);
        const info = await container.inspect();

        if (info.State.Running) {
          return existing;
        }
      } catch {}
    }

    const projectRoot = await resolveHostProjectRoot(userId, projectId);

    const image = getImageForLanguage(language);

    const activeKey = `active_sessions:${userId}`;
    
    const members = await redis.smembers(activeKey);
    for (const member of members) {
      if (!(await redis.get(getSessionKey(userId, member)))) {
        await redis.srem(activeKey, member);
      }
    }

    const activeCount = await redis.scard(activeKey);
    const isMember = await redis.sismember(activeKey, String(projectId));
    if (activeCount >= 3 && !isMember) {
      throw new Error("Maximum concurrent sessions (3) reached. Please stop another active environment first.");
    }

    const userStr = resolveContainerUser();

    // \u expands to "I have no name!" when UID 1000 has no /etc/passwd entry inside
    // the container, so we hardcode a label instead.
    const promptUser = projectName
      ? projectName.replace(/[^a-zA-Z0-9 _-]/g, "").replace(/\s+/g, "-").slice(0, 32) || language
      : language;

    const containerConfig = {
      Image: image,
      Tty: true,
      WorkingDir: "/workspace",
      Env: [
        "TERM=xterm-256color",
        "npm_config_cache=/tmp/npm-cache",
        "PIP_CACHE_DIR=/tmp/pip-cache"
      ],
      Hostname: "workspace",

      Cmd: [
        "bash",
        "-c",
        `echo "export PS1='\\[\\033[1;32m\\]${promptUser}@\\h\\[\\033[0m\\]:\\[\\033[1;34m\\]\\w\\[\\033[0m\\]\\$ '" > ${IDE_BASHRC_PATH} && echo "alias ls='ls --color=auto'" >> ${IDE_BASHRC_PATH} && echo "alias ll='ls -la --color=auto'" >> ${IDE_BASHRC_PATH} && echo "alias grep='grep --color=auto'" >> ${IDE_BASHRC_PATH} && sleep infinity`
      ],

      Labels: {
        sessionKey: key,
      },

      HostConfig: {
        Binds: [
          `${projectRoot}:/workspace`
        ],
        Memory: 2048 * 1024 * 1024,
        NanoCPUs: 1 * 1e9,
        PidsLimit: 256,
        SecurityOpt: ["no-new-privileges"],
      },
    };

    containerConfig.User = userStr;

    const container = await docker.createContainer(containerConfig);

    await container.start();

    const sessionData = {
      containerId: container.id,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
    };

    await redis.set(
      key,
      JSON.stringify(sessionData),
      "EX",
      SESSION_TTL_SECONDS,
    );

    await redis.sadd(activeKey, String(projectId));
    await redis.expire(activeKey, SESSION_TTL_SECONDS * 2);

    return sessionData;
  }

  async getSession(userId, projectId) {
    const key = getSessionKey(userId, projectId);
    const data = await redis.get(key);
    return data ? JSON.parse(data) : null;
  }

  async stopSession(userId, projectId) {
    const key = getSessionKey(userId, projectId);
    const data = await redis.get(key);

    if (!data) return;

    const { containerId } = JSON.parse(data);

    try {
      const container = docker.getContainer(containerId);
      await container.stop();
      await container.remove();
    } catch (err) {
      console.error("Error stopping container:", err.message);
    }

    await redis.del(key);
    await redis.srem(`active_sessions:${userId}`, String(projectId));
  }

  async updateActivity(userId, projectId) {
    const key = getSessionKey(userId, projectId);
    const data = await redis.get(key);

    if (!data) return;

    const session = JSON.parse(data);
    session.lastActiveAt = Date.now();

    await redis.set(key, JSON.stringify(session), "EX", SESSION_TTL_SECONDS);
  }
}

export const sessionService = new SessionService();
export default sessionService;
