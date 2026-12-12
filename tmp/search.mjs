// 1회용: 부산 ↔ 중국 남부 항공권 검색 결과를 tmp/result.txt 로 저장
import fs from "node:fs";
import { chromium } from "playwright";
import { googleFlightsUrl } from "../src/flights.js";
const cities = ["HKG","MFM","CAN","SZX","XMN","KWL","SYX","HAK","DYG","KMG"];
const jobs = [];
for (const c of cities) {
  jobs.push({ label: `${c} 가는편 1/14 직항`, f: { from: "PUS", to: c, depart: "2027-01-14", adults: 1, nonstop: true } });
  jobs.push({ label: `${c} 오는편 1/18 직항`, f: { from: c, to: "PUS", depart: "2027-01-18", adults: 1, nonstop: true } });
}
for (const c of ["SZX","SYX","HAK","KMG","CAN"]) {
  jobs.push({ label: `${c} 가는편 1/14 경유포함`, f: { from: "PUS", to: c, depart: "2027-01-14", adults: 1 } });
  jobs.push({ label: `${c} 오는편 1/18 경유포함`, f: { from: c, to: "PUS", depart: "2027-01-18", adults: 1 } });
}
const b = await chromium.launch();
const ctx = await b.newContext({ locale: "ko-KR", timezoneId: "Asia/Seoul" });
let out = "";
for (const j of jobs) {
  const p = await ctx.newPage();
  try {
    await p.goto(googleFlightsUrl(j.f), { waitUntil: "domcontentloaded", timeout: 60000 });
    await p.waitForFunction(() => /₩\s?[\d,]+/.test(document.body.innerText) || /항공편이 없습니다|결과 없음|No results/.test(document.body.innerText), null, { timeout: 40000 }).catch(() => {});
    await p.waitForTimeout(4000);
    let t = await p.evaluate(() => document.body.innerText);
    const a = t.indexOf("정렬됨"), e = t.indexOf("언어");
    t = t.slice(a > 0 ? a : 0, e > 0 ? e : 5000)
      .replace(/CO2e[^\n]*\n|[-+]?\d+% 배출\n|평균 배출량\n|날짜 표\n|가격 그래프\n|가격 추적[^\n]*\n|모든 날짜\n|숙박료 정보\n|가격 변동 내역 보기\n/g, "")
      .replace(/\n\s*–\s*\n/g, " – ").slice(0, 3000);
    out += `\n===== ${j.label}\n${t}\n`;
  } catch (err) { out += `\n===== ${j.label}\nERROR ${err.message.split("\n")[0]}\n`; }
  await p.close();
}
await b.close();
fs.writeFileSync("tmp/result.txt", out);
