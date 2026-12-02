import fs from "node:fs";
import path from "node:path";

const statePath = path.resolve("data", "seen.json");

export function loadSeen() {
  if (!fs.existsSync(statePath)) return new Set();
  const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
  return new Set(Array.isArray(parsed.items) ? parsed.items : []);
}

export function saveSeen(seen) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(
    statePath,
    JSON.stringify({ updatedAt: new Date().toISOString(), items: [...seen].sort() }, null, 2)
  );
}

export function dealKey(deal) {
  return [deal.siteId, deal.url || "", deal.title || ""].join("::");
}
