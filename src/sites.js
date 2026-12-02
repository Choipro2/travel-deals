import fs from "node:fs";
import path from "node:path";

export function loadSites() {
  const configPath = path.resolve("config", "sites.json");
  const sites = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const enabled = (process.env.ENABLED_SITES || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  if (enabled.length === 0) return sites;
  return sites.filter((site) => enabled.includes(site.id));
}
