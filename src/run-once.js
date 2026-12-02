// GitHub Actions에서 하루 세 번 실행: 여행사 특가 확인 + 항공권 가격 확인 → index.html(현황 페이지) 만들기
import { loadEnv } from "./env.js";
import { loadSites } from "./sites.js";
import { dealKey, loadSeen, saveSeen } from "./state.js";
import { scrapeSite } from "./scrapers/browser.js";
import { loadWatch, classify } from "./watch.js";
import { appendHistory, loadHistory, saveStatus, writeReport } from "./report.js";
import { checkFlights } from "./flights.js";

loadEnv();
if (process.argv.includes("--dry-run")) process.env.DRY_RUN = "1";
const dryRun = process.env.DRY_RUN === "1";
const skipDeals = process.argv.includes("--flights-only");

const startedAt = new Date().toISOString();
console.log(`[${startedAt}] 여행 특가·항공권 확인 시작${dryRun ? " (미리보기)" : ""}`);

const watch = loadWatch();
const seen = loadSeen();
const freshDeals = [];
const siteStatus = [];
let excludedCount = 0;

for (const site of skipDeals ? [] : loadSites()) {
  const st = { id: site.id, name: site.name, found: 0, fresh: 0, error: null };
  try {
    console.log(`${site.name} 확인 중...`);
    const deals = await scrapeSite(site);
    st.found = deals.length;
    for (const deal of deals) {
      const key = dealKey(deal);
      if (seen.has(key)) continue;
      seen.add(key);
      const { excludedBy, matched } = classify(deal, watch);
      if (excludedBy) {
        excludedCount++;
        continue;
      }
      if (watch.onlyInterests && matched.length === 0) continue;
      deal.matched = matched;
      freshDeals.push(deal);
      st.fresh++;
    }
    console.log(`  링크 ${st.found}개, 새 특가 ${st.fresh}건`);
  } catch (error) {
    st.error = error.message.split("\n")[0];
    console.error(`  ${site.name} 실패: ${st.error}`);
  }
  siteStatus.push(st);
}

// 관심 여행지에 해당하는 특가를 먼저, 그다음 키워드 점수 순
freshDeals.sort((a, b) => (b.matched.length > 0) - (a.matched.length > 0) || b.score - a.score);
console.log(freshDeals.length ? `새 특가 ${freshDeals.length}건 (현황 페이지로 확인)` : "새 여행 특가가 없어요.");

let flightResult = { flights: [], history: [], errors: [] };
try {
  flightResult = await checkFlights();
} catch (error) {
  console.error(`항공권 확인 실패: ${error.message.split("\n")[0]}`);
}

if (!dryRun && !skipDeals) saveSeen(seen);

const history = dryRun || skipDeals ? [...freshDeals, ...loadHistory()] : appendHistory(freshDeals);
const status = {
  startedAt,
  finishedAt: new Date().toISOString(),
  dryRun,
  sent: false,
  sendError: null,
  kakaoOn: false,
  freshCount: freshDeals.length,
  matchedCount: freshDeals.filter((d) => d.matched.length).length,
  excludedCount,
  sites: siteStatus,
  flightErrors: flightResult.errors
};
if (!dryRun && !skipDeals) saveStatus(status);
const report = writeReport(history, status, flightResult);
console.log(`현황 페이지: ${report}`);
