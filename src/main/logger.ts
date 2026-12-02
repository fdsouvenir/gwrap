import fs from "node:fs";
import path from "node:path";
import { app } from "electron";

type LogLevel = "INFO" | "WARN" | "ERROR";

const MAX_LOG_BYTES = 1024 * 1024;
const MAX_LOG_BACKUPS = 3;
const URL_KEY_PATTERN = /(url|uri|link)/i;

export function redactUrlForLog(value: string): string {
  try {
    const parsed = new URL(value);
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return value;
  }
}

/** Scheme and host only: link paths in mail often carry tokens. */
export function originForLog(value: string): string {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "mailto:" ? "mailto:" : parsed.origin;
  } catch {
    return "invalid-url";
  }
}

class Logger {
  private initialized = false;
  private logFilePath = "";
  directory = "";

  init(): void {
    if (this.initialized) {
      return;
    }

    try {
      const logDir = path.join(app.getPath("userData"), "logs");
      fs.mkdirSync(logDir, { recursive: true, mode: 0o700 });
      this.logFilePath = path.join(logDir, "gwrap.log");
      this.ensureLogFile();
      this.directory = logDir;
      this.initialized = true;
    } catch (error) {
      console.error(`gwrap: file logging unavailable: ${String(error)}`);
    }
  }

  info(message: string, meta?: Record<string, unknown>): void {
    this.write("INFO", message, meta);
  }

  warn(message: string, meta?: Record<string, unknown>): void {
    this.write("WARN", message, meta);
  }

  error(message: string, meta?: Record<string, unknown>): void {
    this.write("ERROR", message, meta);
  }

  private write(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
    const timestamp = new Date().toISOString();
    const metaText = meta ? ` ${JSON.stringify(this.sanitizeMeta(meta))}` : "";
    const line = `[${timestamp}] ${level} ${message}${metaText}\n`;

    if (!this.initialized) {
      console.log(line.trim());
      return;
    }

    try {
      this.rotateIfNeeded(Buffer.byteLength(line));
      fs.appendFileSync(this.logFilePath, line);
    } catch {
      // Logging must never take the app down; stdout still has the line.
    }
    console.log(line.trim());
  }

  private sanitizeMeta(meta: Record<string, unknown>): Record<string, unknown> {
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(meta)) {
      sanitized[key] = this.sanitizeValue(key, value);
    }
    return sanitized;
  }

  private sanitizeValue(key: string, value: unknown): unknown {
    if (typeof value === "string") {
      return URL_KEY_PATTERN.test(key) ? redactUrlForLog(value) : value;
    }

    if (Array.isArray(value)) {
      return value.map((entry) => this.sanitizeValue(key, entry));
    }

    if (value && typeof value === "object") {
      const nested: Record<string, unknown> = {};
      for (const [nestedKey, nestedValue] of Object.entries(value as Record<string, unknown>)) {
        nested[nestedKey] = this.sanitizeValue(nestedKey, nestedValue);
      }
      return nested;
    }

    return value;
  }

  private ensureLogFile(): void {
    const fd = fs.openSync(this.logFilePath, "a", 0o600);
    fs.closeSync(fd);
    fs.chmodSync(this.logFilePath, 0o600);
  }

  private rotateIfNeeded(nextLineBytes: number): void {
    try {
      const currentBytes = fs.statSync(this.logFilePath).size;
      if (currentBytes + nextLineBytes <= MAX_LOG_BYTES) {
        return;
      }

      for (let index = MAX_LOG_BACKUPS - 1; index >= 1; index -= 1) {
        const from = `${this.logFilePath}.${index}`;
        const to = `${this.logFilePath}.${index + 1}`;
        if (fs.existsSync(from)) {
          fs.renameSync(from, to);
        }
      }

      fs.renameSync(this.logFilePath, `${this.logFilePath}.1`);
      this.ensureLogFile();
    } catch {
      this.ensureLogFile();
    }
  }
}

export const logger = new Logger();
