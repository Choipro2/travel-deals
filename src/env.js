import fs from "node:fs";
import path from "node:path";

const defaultPath = () => path.resolve(".env");

export function loadEnv(filePath = defaultPath()) {
  if (!fs.existsSync(filePath)) return;

  const lines = fs.readFileSync(filePath, "utf8").replace(/^﻿/, "").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const splitAt = trimmed.indexOf("=");
    if (splitAt === -1) continue;

    const key = trimmed.slice(0, splitAt).trim();
    const value = trimmed.slice(splitAt + 1).trim().replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

// .env 안의 해당 값만 바꾸고 나머지 줄(주석·순서)은 그대로 둔다. 없는 키는 맨 끝에 추가.
export function saveEnvValues(updates, filePath = defaultPath()) {
  const text = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8").replace(/^﻿/, "") : "";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.length ? text.replace(/(\r?\n)+$/, "").split(/\r?\n/) : [];
  const pending = { ...updates };

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^\s*([A-Za-z0-9_]+)\s*=/);
    if (match && Object.prototype.hasOwnProperty.call(pending, match[1])) {
      lines[i] = `${match[1]}=${pending[match[1]]}`;
      delete pending[match[1]];
    }
  }
  for (const [key, value] of Object.entries(pending)) lines.push(`${key}=${value}`);

  fs.writeFileSync(filePath, lines.join(eol) + eol, "utf8");
  for (const [key, value] of Object.entries(updates)) process.env[key] = String(value);
}
