import fs from "node:fs";
import path from "node:path";

const historyPath = path.resolve("data", "deals.json");
const statusPath = path.resolve("data", "status.json");
const reportPath = path.resolve(process.env.REPORT_PATH || "index.html");
const KEEP = 400;

export function loadHistory() {
  return fs.existsSync(historyPath) ? JSON.parse(fs.readFileSync(historyPath, "utf8")) : [];
}

export function appendHistory(deals) {
  const next = [...deals, ...loadHistory()].slice(0, KEEP);
  fs.mkdirSync(path.dirname(historyPath), { recursive: true });
  fs.writeFileSync(historyPath, JSON.stringify(next, null, 2));
  return next;
}

export function saveStatus(status) {
  fs.mkdirSync(path.dirname(statusPath), { recursive: true });
  fs.writeFileSync(statusPath, JSON.stringify(status, null, 2));
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

// 서버(GitHub)에 한국어 날짜 형식이 없을 수 있어 직접 만든다: "12. 2. 오전 10:06"
function kst(iso) {
  const d = new Date(new Date(iso).getTime() + 9 * 3600e3);
  const h = d.getUTCHours();
  return `${d.getUTCMonth() + 1}. ${d.getUTCDate()}. ${h < 12 ? "오전" : "오후"} ${String(h % 12 || 12).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

const AIRPORT = { PUS: "부산", ICN: "인천", HAN: "하노이", DAD: "다낭", CXR: "나트랑", SGN: "호치민", PQC: "푸꾸옥", BKK: "방콕", CEB: "세부", GUM: "괌", KIX: "오사카", FUK: "후쿠오카", NRT: "도쿄", CTS: "삿포로", OKA: "오키나와", PVG: "상하이", TPE: "타이베이" };
const man = (won) => `${(won / 10000).toFixed(1)}만원`;
const md = (ymd) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`;
const kstDay = (iso) => new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString().slice(0, 10);

// 날짜별 최저가로 작은 선 그래프(SVG)
function sparkline(days) {
  if (days.length < 2) return "";
  const W = 560, H = 120, P = 24;
  const vals = days.map((d) => d.price);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const x = (i) => P + (i * (W - 2 * P)) / (days.length - 1);
  const y = (v) => P + ((hi - v) * (H - 2 * P)) / span;
  const pts = days.map((d, i) => `${x(i).toFixed(1)},${y(d.price).toFixed(1)}`).join(" ");
  const minI = vals.indexOf(lo);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="날짜별 최저가 추이">
<polyline points="${pts}" fill="none" stroke="var(--acc)" stroke-width="2.5" stroke-linejoin="round"/>
${days.map((d, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(d.price).toFixed(1)}" r="${i === minI ? 5 : 3}" fill="${i === minI ? "var(--ok)" : "var(--acc)"}"><title>${md(d.day)} ${man(d.price)}</title></circle>`).join("")}
<text x="${P}" y="${H - 4}" class="ax">${md(days[0].day)}</text><text x="${W - P}" y="${H - 4}" class="ax" text-anchor="end">${md(days.at(-1).day)}</text>
<text x="${x(minI).toFixed(1)}" y="${(y(lo) - 9).toFixed(1)}" class="lb" text-anchor="${minI === 0 ? "start" : minI === days.length - 1 ? "end" : "middle"}">최저 ${man(lo)}</text></svg>`;
}

function flightCards(flightResult) {
  const { flights = [], history = [], errors = [] } = flightResult || {};
  if (!flights.length) return "";
  const cards = flights.map((f) => {
    const rows = history.filter((r) => r.name === f.name);
    const err = errors.find((e) => e.name === f.name);
    const byDay = {};
    for (const r of rows) { const d = kstDay(r.checkedAt); if (!byDay[d] || r.price < byDay[d].price) byDay[d] = { day: d, price: r.price }; }
    const days = Object.values(byDay).sort((a, b) => a.day.localeCompare(b.day)).slice(-45);
    const last = rows.at(-1);
    const route = `${AIRPORT[f.from] || f.from} → ${AIRPORT[f.to] || f.to}`;
    const dates = `${md(f.depart)}${f.return ? `~${md(f.return)} 왕복` : " 편도"}`;
    const pax = `성인 ${f.adults ?? 1}${f.children ? ` · 아이 ${f.children}` : ""}`;
    const cond = [f.nonstop ? "직항" : "", (f.airlines || []).length ? f.airlines.join("·") : "모든 항공사"].filter(Boolean).join(" · ");
    const link = last?.url || err?.url || "";
    if (!last) return `<div class="fl"><div class="fh"><b>${esc(f.name)}</b><span class="sub">${route} · ${dates} · ${esc(cond)} · ${pax}</span></div><p class="bad">아직 가격을 못 가져왔어요. ${esc(err?.error || "")}</p></div>`;
    const lowest = rows.reduce((a, b) => (b.price < a.price ? b : a));
    const prevDay = days.length > 1 ? days.at(-2) : null;
    const diff = prevDay ? last.price - prevDay.price : 0;
    const chg = !prevDay || diff === 0 ? "" : `<span class="${diff < 0 ? "down" : "up"}">${diff < 0 ? "▼" : "▲"} ${man(Math.abs(diff))}</span> <span class="sub">(${md(prevDay.day)} 대비)</span>`;
    const target = f.targetPrice > 0 ? `<span class="${last.price <= f.targetPrice ? "hit" : "sub"}">🎯 목표 ${man(f.targetPrice)}${last.price <= f.targetPrice ? " 달성!" : ""}</span>` : "";
    const left = Math.ceil((new Date(f.depart) - new Date(kstDay(new Date().toISOString()))) / 86400e3);
    return `<div class="fl">
<div class="fh"><b>${esc(f.name)}</b><span class="sub">${route} · ${dates} · ${esc(cond)} · ${pax} · 출발까지 ${left}일</span></div>
<div class="fp"><span class="big">${man(last.price)}</span><span class="sub">₩${last.price.toLocaleString("ko-KR")} · ${esc(last.airline || "")} ${esc(last.departTime || "")} 출발</span>${chg}</div>
<div class="fm"><span>지금까지 최저 <b>${man(lowest.price)}</b> (${md(kstDay(lowest.checkedAt))})</span>${last.level ? `<span>구글 가격 수준 <b class="lv-${esc(last.level)}">${esc(last.level)}</b></span>` : ""}${target}<span class="sub">확인 ${kst(last.checkedAt)}</span></div>
${err ? `<p class="warn">이번 확인은 실패했어요: ${esc(err.error)} (위 가격은 지난 기록)</p>` : ""}
${sparkline(days)}
${link ? `<a class="btn" href="${esc(link)}" target="_blank" rel="noopener">구글 항공권에서 보기 →</a>` : ""}
</div>`;
  });
  return `<section class="card"><h2>✈️ 항공권 가격 추이</h2>${cards.join("")}<p class="sub">하루 세 번 구글 항공권 최저가(1인·세금 포함)를 기록해요. 그래프는 날짜별 최저가예요. 실제 예매 가격은 항공사 사이트에서 다시 확인하세요.</p></section>`;
}

// 현황 페이지(index.html). GitHub Pages로 공유되고, 매 실행마다 새로 만든다.
export function writeReport(history, status, flightResult) {
  const interestNames = [...new Set(history.flatMap((d) => d.matched || []))];
  const rows = history
    .map((d) => {
      const tags = (d.matched || []).map((m) => `<span class="tag">${esc(m)}</span>`).join("") + (d.foundAt >= status.startedAt ? '<span class="new">NEW</span>' : "");
      return `<tr data-m="${esc((d.matched || []).join("|"))}" data-s="${esc(d.siteName)}"><td class="t">${kst(d.foundAt)}</td><td>${esc(d.siteName)}</td><td><a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.title)}</a> ${tags}</td></tr>`;
    })
    .join("\n");
  const siteRows = status.sites
    .map((s) => {
      const state = s.error ? `<span class="bad">실패</span>` : s.found === 0 ? `<span class="warn">0건</span>` : `<span class="ok">정상</span>`;
      return `<tr><td>${esc(s.name)}</td><td>${state}</td><td class="n">${s.found}</td><td class="n">${s.fresh}</td><td class="err">${esc(s.error || (s.found === 0 ? "특가 링크를 하나도 못 찾았어요. 사이트 주소가 바뀌었을 수 있어요." : ""))}</td></tr>`;
    })
    .join("\n");
  const sites = [...new Set(history.map((d) => d.siteName))];

  const html = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>여행 특가 현황</title>
<style>
:root{--bg:#f3f5f8;--card:#fff;--fg:#17202c;--mut:#5d6878;--line:#dde3ea;--acc:#c2410c;--ok:#15803d;--warn:#a16207;--bad:#b91c1c;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#0f141b;--card:#161d27;--fg:#e6ebf1;--mut:#97a3b2;--line:#283241;--acc:#fb923c;--ok:#4ade80;--warn:#facc15;--bad:#f87171}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 "Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif}
.wrap{max-width:1000px;margin:0 auto;padding:24px 16px 48px;display:grid;gap:16px}
h1{margin:0;font-size:26px}.sub{color:var(--mut);margin:0}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;display:grid;gap:10px;min-width:0}
h2{margin:0;font-size:16px}.box{overflow-x:auto}
table{border-collapse:collapse;width:100%;min-width:560px}th,td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{font-size:12px;color:var(--mut)}td.t{white-space:nowrap;color:var(--mut);font-size:13px}td.n{text-align:right}td.err{font-size:12px;color:var(--mut)}
a{color:var(--fg)}a:hover{color:var(--acc)}
.tag{display:inline-block;font-size:11px;font-weight:700;color:var(--acc);border:1px solid var(--acc);border-radius:999px;padding:0 7px;margin-left:4px}
.new{display:inline-block;font-size:11px;font-weight:700;color:#fff;background:var(--ok);border-radius:999px;padding:0 7px;margin-left:4px}
.ok{color:var(--ok);font-weight:700}.warn{color:var(--warn);font-weight:700}.bad{color:var(--bad);font-weight:700}
.filters{display:flex;gap:6px;flex-wrap:wrap}.filters button{font:inherit;font-size:13px;border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:999px;padding:4px 11px;cursor:pointer}
.filters button.on{background:var(--acc);border-color:var(--acc);color:#fff}
.card{grid-template-columns:minmax(0,1fr)}.warn,.bad{overflow-wrap:anywhere}
.fl{display:grid;gap:6px;padding:12px 0;border-top:1px solid var(--line)}.fl:first-of-type{border-top:0;padding-top:0}
.fh{display:flex;gap:10px;flex-wrap:wrap;align-items:baseline}.fh b{font-size:16px}
.fp{display:flex;gap:10px;flex-wrap:wrap;align-items:baseline}.big{font-size:30px;font-weight:800;letter-spacing:-.5px}
.fm{display:flex;gap:16px;flex-wrap:wrap;font-size:14px;color:var(--mut)}.fm b{color:var(--fg)}
.down{color:var(--ok);font-weight:700}.up{color:var(--bad);font-weight:700}.hit{color:var(--ok);font-weight:700}
.lv-낮음{color:var(--ok)!important}.lv-높음{color:var(--bad)!important}
.spark{width:100%;max-width:560px;height:auto}.spark .ax{font-size:11px;fill:var(--mut)}.spark .lb{font-size:12px;font-weight:700;fill:var(--ok)}
.btn{justify-self:start;font-size:14px;font-weight:700;color:var(--acc);text-decoration:none}
.stats{display:flex;gap:18px;flex-wrap:wrap;color:var(--mut)}.stats b{color:var(--fg);font-size:18px}
</style></head><body><div class="wrap">
<header><h1>여행 특가 현황</h1><p class="sub">마지막 확인 ${kst(status.finishedAt)} · ${status.dryRun ? "미리보기 실행" : status.freshCount ? `새 특가 ${status.freshCount}건` : "새 특가 없음"} · 매일 9시·12시·17시쯤 자동 확인</p></header>
${flightCards(flightResult)}
<section class="card"><div class="stats"><span>이번에 새로 찾은 특가 <b>${status.freshCount}</b>건</span><span>관심 여행지 <b>${status.matchedCount}</b>건</span><span>제외 단어로 뺀 특가 <b>${status.excludedCount}</b>건</span><span>최근 기록 <b>${history.length}</b>건</span></div></section>
<section class="card"><h2>사이트별 상태 (이번 확인)</h2><div class="box"><table><thead><tr><th>사이트</th><th>상태</th><th>찾은 링크</th><th>새 특가</th><th>메모</th></tr></thead><tbody>${siteRows}</tbody></table></div></section>
<section class="card"><h2>최근 알림 기록</h2>
<div class="filters" id="f"><button data-k="" class="on">전체</button><button data-k="★">★ 관심 여행지만</button>${interestNames.map((n) => `<button data-k="m:${esc(n)}">${esc(n)}</button>`).join("")}${sites.map((n) => `<button data-k="s:${esc(n)}">${esc(n)}</button>`).join("")}</div>
<div class="box"><table><thead><tr><th>찾은 때</th><th>사이트</th><th>특가</th></tr></thead><tbody id="rows">${rows || '<tr><td colspan="3">아직 기록이 없어요.</td></tr>'}</tbody></table></div></section>
<p class="sub">항공권은 config/flights.json, 관심 여행지·제외 단어는 config/watch.json, 확인할 사이트는 config/sites.json에서 바꿀 수 있어요 (GitHub 저장소에서 수정).</p>
</div>
<script>
document.getElementById("f").addEventListener("click",function(e){var b=e.target.closest("button");if(!b)return;
[].forEach.call(this.children,function(x){x.classList.toggle("on",x===b)});var k=b.getAttribute("data-k");
[].forEach.call(document.querySelectorAll("#rows tr"),function(r){var m=r.getAttribute("data-m")||"",s=r.getAttribute("data-s")||"";
var show=!k||(k==="★"&&m)||(k.indexOf("m:")===0&&m.split("|").indexOf(k.slice(2))>=0)||(k.indexOf("s:")===0&&s===k.slice(2));r.hidden=!show;});});
</script></body></html>`;
  fs.writeFileSync(reportPath, html, "utf8");
  return reportPath;
}
