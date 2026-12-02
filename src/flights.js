// 항공권 가격 확인 (구글 항공권)
// config/flights.json 에 적은 노선·날짜의 최저가를 찾아 data/flights.json 에 기록한다.
import fs from "node:fs";
import path from "node:path";

const configPath = path.resolve("config", "flights.json");
const historyPath = path.resolve("data", "flights.json");
const KEEP = 3000;

export function loadFlightConfig() {
  if (!fs.existsSync(configPath)) return [];
  const cfg = JSON.parse(fs.readFileSync(configPath, "utf8").replace(/^﻿/, ""));
  const today = new Date().toISOString().slice(0, 10);
  return (cfg.flights || []).filter((f) => f.depart && f.depart >= today);
}

export function loadFlightHistory() {
  return fs.existsSync(historyPath) ? JSON.parse(fs.readFileSync(historyPath, "utf8")) : [];
}

function saveFlightHistory(rows) {
  fs.mkdirSync(path.dirname(historyPath), { recursive: true });
  fs.writeFileSync(historyPath, JSON.stringify(rows.slice(-KEEP), null, 1));
}

// ---------- 구글 항공권 검색 주소 만들기 (tfs = protobuf를 base64로) ----------
function varint(n) {
  const out = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
  return out;
}
const tag = (field, wire) => varint((field << 3) | wire);
const bytesField = (field, bytes) => [...tag(field, 2), ...varint(bytes.length), ...bytes];
const strField = (field, s) => bytesField(field, [...Buffer.from(String(s), "utf8")]);
const intField = (field, n) => [...tag(field, 0), ...varint(n)];

function leg(date, from, to, f) {
  let b = strField(2, date);
  if (f.nonstop) b = b.concat(intField(5, 0));
  for (const a of f.airlines || []) if (a) b = b.concat(strField(6, a));
  b = b.concat(bytesField(13, strField(2, from)), bytesField(14, strField(2, to)));
  return b;
}

export function googleFlightsUrl(f) {
  let info = bytesField(3, leg(f.depart, f.from, f.to, f));
  if (f.return) info = info.concat(bytesField(3, leg(f.return, f.to, f.from, f)));
  const pax = [
    ...Array(Number(f.adults ?? 1)).fill(1),
    ...Array(Number(f.children ?? 0)).fill(2)
  ];
  info = info.concat(bytesField(8, pax), intField(9, 1), [...tag(19, 0), ...varint(f.return ? 1 : 2)]);
  const tfs = Buffer.from(info).toString("base64");
  return `https://www.google.com/travel/flights/search?tfs=${encodeURIComponent(tfs)}&hl=ko&curr=KRW&gl=KR`;
}

// ---------- 화면 글자에서 항공편·가격 뽑기 ----------
// 구글 화면은 두 가지 순서로 나온다:
//  ① 오전 8:10 / – / 오전 11:00 / 비엣젯항공 / 4시간 50분 / PUS–HAN / 직항 / ... / ₩466,008 / 왕복
//  ② 오후 2:30 / PUS / 오후 5:20 / HAN / ₩414,963 / 왕복 / 직항4시간 50분비엣젯항공
export function parseFlightsText(text) {
  const lines = String(text).split("\n").map((s) => s.trim()).filter(Boolean);
  const timeRe = /^(오전|오후) \d{1,2}:\d{2}/;
  const stopRe = /^(직항|경유 ?\d+회)/;
  const isNoise = (s) =>
    timeRe.test(s) || /^[–-]$/.test(s) || /^\d+시간/.test(s) || /^\d+분/.test(s) || /^[A-Z]{3}([–-][A-Z]{3})?$/.test(s) ||
    /CO2|배출|^\+?\d+일$/.test(s) || stopRe.test(s) || /^₩/.test(s) || /^(왕복|편도)/.test(s);
  const results = [];
  let prevEnd = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^₩\s?([\d,]+)$/);
    if (!m || !/^(왕복|편도)/.test(lines[i + 1] || "")) continue;
    let before = lines.slice(Math.max(prevEnd, i - 14), i);
    const firstTime = before.findIndex((s) => timeRe.test(s));
    if (firstTime > 0) before = before.slice(firstTime); // 항공편 블록은 출발 시각부터
    const after = lines.slice(i + 2, i + 3); // ② 형식
    const time = before.find((s) => timeRe.test(s));
    let stops = (before.find((s) => stopRe.test(s)) || "").match(stopRe)?.[0] || "";
    let airline = before.find((s) => !isNoise(s) && /(항공|air|jet|에어)/i.test(s)) || "";
    if (!airline && after[0] && stopRe.test(after[0])) {
      stops = after[0].match(stopRe)[0];
      airline = after[0].replace(stopRe, "").replace(/^\s*\d+시간( \d+분)?/, "").replace(/^\s*\d+분/, "").trim();
    }
    results.push({ price: Number(m[1].replace(/,/g, "")), depart: time ? time.match(timeRe)[0] : "", stops, airline });
    prevEnd = i + 2;
  }
  const level = (String(text).match(/가격이 현재 (낮|보통|높)/) || [])[1];
  return { results, level: level ? { 낮: "낮음", 보통: "보통", 높: "높음" }[level] : "" };
}

async function checkOne(context, f) {
  const url = googleFlightsUrl(f);
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page
      .waitForFunction(() => /₩\s?[\d,]+\s*\n\s*(왕복|편도)/.test(document.body.innerText), null, { timeout: 45000 })
      .catch(() => undefined);
    await page.waitForTimeout(2500);
    const text = await page.evaluate(() => document.body.innerText);
    const { results, level } = parseFlightsText(text);
    if (results.length === 0) {
      console.log("  [화면 글자 일부]\n" + text.replace(/\n{2,}/g, "\n").slice(0, 2500));
      throw new Error("가격을 찾지 못했어요 (구글 화면이 바뀌었거나 항공편이 없음)");
    }
    const best = results.reduce((a, b) => (b.price < a.price ? b : a));
    return { price: best.price, airline: best.airline, departTime: best.depart, stops: best.stops, level, url, count: results.length };
  } finally {
    await page.close();
  }
}

export async function checkFlights() {
  const flights = loadFlightConfig();
  if (flights.length === 0) return { flights: [], history: loadFlightHistory(), errors: [] };
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: process.env.HEADLESS !== "0", executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
  });
  const history = loadFlightHistory();
  const errors = [];
  const checkedAt = new Date().toISOString();
  try {
    for (const f of flights) {
      try {
        console.log(`✈️ ${f.name} 가격 확인 중...`);
        let r;
        try {
          r = await checkOne(context, f);
        } catch (first) {
          console.log(`  한 번 더 시도해요 (${first.message.split("\n")[0]})`);
          await new Promise((ok) => setTimeout(ok, 5000));
          r = await checkOne(context, f);
        }
        history.push({ checkedAt, name: f.name, ...r });
        console.log(`  최저 ${r.price.toLocaleString()}원 (${r.airline} ${r.departTime}) · 가격 수준 ${r.level || "-"}`);
      } catch (error) {
        const msg = error.message.split("\n")[0].replace(/ at https?:\/\/\S+/, "").replace(/^page\.\w+: /, "");
        errors.push({ name: f.name, error: msg, url: googleFlightsUrl(f) });
        console.error(`  ${f.name} 실패: ${msg}`);
      }
    }
  } finally {
    await browser.close();
  }
  saveFlightHistory(history);
  return { flights, history, errors, checkedAt };
}
