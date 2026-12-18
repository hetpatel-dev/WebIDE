import { spawn } from "child_process";
import { resolveHostProjectRoot } from "../utils/projectPath.js";
import { getExecutionConfig, resolveContainerUser } from "../config/runtime.js";

class ExecutionService {
  async executeStateless({ userId, projectId, language, entryPoint }) {
    if (!entryPoint) {
      throw new Error("Entry point not defined");
    }

    const projectRoot = await resolveHostProjectRoot(userId, projectId);
    const { image, command, timeoutMs = 10000 } = getExecutionConfig(language, entryPoint);

    return new Promise((resolve, reject) => {
      try {
        const dockerArgs = [
          "run",
          "--rm",

          "--network=none",
          "--memory=256m",
          "--cpus=0.5",
          "--pids-limit=64",
          "--security-opt",
          "no-new-privileges",

          "--user",
          resolveContainerUser(),

          "--read-only",

          "--tmpfs",
          "/tmp",

          "-v",
          `${projectRoot}:/workspace:rw`,

          "-w",
          "/workspace",

          image,
          ...command,
        ];

        const dockerProcess = spawn("docker", dockerArgs);

        let stdout = "";
        let stderr = "";

        const timeout = setTimeout(() => {
          dockerProcess.kill("SIGKILL");
        }, timeoutMs);

        dockerProcess.stdout.on("data", (data) => {
          stdout += data.toString();
        });

        dockerProcess.stderr.on("data", (data) => {
          stderr += data.toString();
        });

        dockerProcess.on("error", (err) => {
          clearTimeout(timeout);
          reject(err);
        });

        dockerProcess.on("close", (code) => {
          clearTimeout(timeout);

          resolve({
            stdout,
            stderr,
            exitCode: code,
          });
        });
      } catch (error) {
        reject(error);
      }
    });
  }
}

export const executionService = new ExecutionService();
export default executionService;
