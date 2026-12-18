import os from "os";
import path from "path";
import docker from "../config/docker.js";
import { BASE_DIR } from "../services/filesystem.service.js";

const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;

let containerInspectPromise = null;

function joinHostPath(basePath, ...segments) {
  const pathImpl = WINDOWS_DRIVE_RE.test(basePath) ? path.win32 : path.posix;
  return pathImpl.join(basePath, ...segments);
}

function getCurrentContainerInfo() {
  if (!containerInspectPromise) {
    containerInspectPromise = docker
      .getContainer(os.hostname())
      .inspect()
      .catch((err) => {
        containerInspectPromise = null;
        throw err;
      });
  }
  return containerInspectPromise;
}

/**
 * Resolve the host-side root path for a user's project so sibling Docker
 * containers receive a valid host bind-mount source even in Docker-out-of-Docker
 * setups. Validates against path traversal and falls back to the local
 * container/host path when no host mapping applies.
 *
 * @param {string|number} userId
 * @param {string|number} projectId
 * @returns {Promise<string>}
 */
export async function resolveHostProjectRoot(userId, projectId) {
  const projectRoot = path.resolve(BASE_DIR, String(userId), String(projectId));
  const baseWithSep = BASE_DIR.endsWith(path.sep) ? BASE_DIR : BASE_DIR + path.sep;

  if (projectRoot === BASE_DIR || !projectRoot.startsWith(baseWithSep)) {
    throw new Error("Path traversal detected");
  }

  const hostBase = process.env.HOST_PROJECT_PATH?.trim();
  if (hostBase) {
    const relSegments = path.relative(BASE_DIR, projectRoot).split(path.sep);
    return joinHostPath(hostBase, ...relSegments);
  }

  if (process.platform === "linux") {
    let info;
    try {
      info = await getCurrentContainerInfo();
    } catch {
      return projectRoot;
    }

    const mounts = Array.isArray(info?.Mounts) ? info.Mounts : [];
    let bestMount = null;

    for (const mount of mounts) {
      if (mount?.Type && mount.Type !== "bind") continue;
      const dest = mount?.Destination?.replace(/\/+$/, "");
      if (!dest || !mount?.Source) continue;

      if (BASE_DIR === dest || BASE_DIR.startsWith(`${dest}/`)) {
        if (!bestMount || dest.length > bestMount.dest.length) {
          bestMount = { dest, source: mount.Source };
        }
      }
    }

    if (bestMount) {
      const relativeSubpath = path.posix.relative(bestMount.dest, projectRoot);
      const segments = relativeSubpath ? relativeSubpath.split("/") : [];
      return joinHostPath(bestMount.source, ...segments);
    }
  }

  return projectRoot;
}
