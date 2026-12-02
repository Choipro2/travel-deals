import fs from "node:fs";
import path from "node:path";

export function loadWatch() {
  const file = path.resolve("config", "watch.json");
  if (!fs.existsSync(file)) return { interests: {}, exclude: [], onlyInterests: false, notify: "page", openPage: true };
  const cfg = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
  return {
    interests: cfg.interests || {},
    exclude: cfg.exclude || [],
    onlyInterests: Boolean(cfg.onlyInterests),
    notify: cfg.notify || "page",
    openPage: cfg.openPage !== false
  };
}

function norm(s) {
  return String(s || "").toLowerCase().replace(/\s+/g, " ");
}

// 특가 제목·주소에서 관심 여행지/제외 단어를 찾는다
export function classify(deal, watch) {
  const hay = norm(`${deal.title} ${decodeSafe(deal.url)}`);
  const excludedBy = watch.exclude.find((w) => hay.includes(norm(w)));
  const matched = Object.entries(watch.interests)
    .filter(([, words]) => words.some((w) => hay.includes(norm(w))))
    .map(([name]) => name);
  return { excludedBy: excludedBy || null, matched };
}

function decodeSafe(url) {
  try {
    return decodeURIComponent(decodeURIComponent(url || ""));
  } catch {
    return url || "";
  }
}
