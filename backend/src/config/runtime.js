import os from "os";
import path from "path";

export const IDE_BASHRC_PATH = "/tmp/.ide_bashrc";

export const LANGUAGE_IMAGES = {
  javascript: "node:24",
  python: "python:3.15-rc",
  c: "gcc:latest",
  cpp: "gcc:latest",
  java: "eclipse-temurin:25-jdk",
};

export const REQUIRED_IMAGES = [...new Set(Object.values(LANGUAGE_IMAGES))];

export function getImageForLanguage(language) {
  if (!Object.hasOwn(LANGUAGE_IMAGES, language)) {
    throw new Error("Unsupported language");
  }
  return LANGUAGE_IMAGES[language];
}

export function getExecutionConfig(language, entryPoint) {
  const image = getImageForLanguage(language);

  switch (language) {
    case "javascript":
      return {
        image,
        command: ["node", entryPoint],
        timeoutMs: 10000,
      };

    case "python":
      return {
        image,
        command: ["python", entryPoint],
        timeoutMs: 10000,
      };

    case "c":
      return {
        image,
        command: ["bash", "-c", 'gcc "$1" -o program && ./program', "_", entryPoint],
        timeoutMs: 15000,
      };

    case "cpp":
      return {
        image,
        command: ["bash", "-c", 'g++ "$1" -o program && ./program', "_", entryPoint],
        timeoutMs: 15000,
      };

    case "java":
      return {
        image,
        command: [
          "bash",
          "-c",
          'javac "$1" && java -cp "$(dirname "$1")" "$2"',
          "_",
          entryPoint,
          path.basename(entryPoint, ".java"),
        ],
        timeoutMs: 25000,
      };
  }
}

export function resolveContainerUser() {
  const { uid, gid } = os.userInfo();
  return uid > 0 && gid > 0 ? `${uid}:${gid}` : "1000:1000";
}
