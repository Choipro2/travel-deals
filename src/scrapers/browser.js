function normalizeWhitespace(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function absoluteUrl(href, baseUrl) {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return null;
  }
}

function scoreText(text, keywords) {
  const haystack = normalizeWhitespace(text).toLowerCase();
  return keywords.reduce((score, keyword) => {
    return haystack.includes(keyword.toLowerCase()) ? score + 1 : score;
  }, 0);
}

async function loginIfConfigured(page, site) {
  if (!site.login) return;
  const [idEnv, passwordEnv] = site.credentialEnv || [];
  const userId = process.env[idEnv];
  const password = process.env[passwordEnv];
  if (!userId || !password) return;

  await page.goto(site.login.url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.fill(site.login.idSelector, userId);
  await page.fill(site.login.passwordSelector, password);
  await Promise.all([
    page.waitForLoadState("networkidle", { timeout: 45000 }).catch(() => undefined),
    page.click(site.login.submitSelector)
  ]);
}

async function scrapeWithPlaywright(site, chromium) {
  const browser = await chromium.launch({ headless: process.env.HEADLESS !== "0" });
  const context = await browser.newContext({
    locale: "ko-KR",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
  });

  const page = await context.newPage();
  const deals = [];

  try {
    await loginIfConfigured(page, site);

    for (const url of site.urls) {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => undefined);

      const anchors = await page.$$eval("a, [role='link'], [onclick]", (links) =>
        links.map((link) => ({
          text: link.innerText || link.textContent || "",
          href: link.getAttribute("href") || link.dataset?.href || "",
          aria: link.getAttribute("aria-label") || "",
          title: link.getAttribute("title") || "",
          alt: [...link.querySelectorAll("img[alt]")].map((img) => img.alt).join(" "),
          onclick: link.getAttribute("onclick") || ""
        }))
      );

      // 링크(a 태그)가 없이 카드를 눌러 이동하는 사이트(모두투어 이벤트 등): 카드 글자를 제목으로, 목록 주소를 링크로 쓴다
      if (site.cardSelector) {
        const pattern = site.cardPattern ? new RegExp(site.cardPattern) : null;
        const cards = await page.$$eval(site.cardSelector, (els) => els.map((el) => el.innerText || ""));
        for (const raw of cards) {
          const text = normalizeWhitespace(raw);
          if (!text || (pattern && !pattern.test(text))) continue;
          // 'D-19'처럼 날마다 바뀌는 글자는 빼야 같은 이벤트를 새 특가로 착각하지 않는다
          const title = normalizeWhitespace(text.replace(/\bD-\d+\b/g, "").replace(/^(일반|공지|진행중)\s+/, "")).slice(0, 120);
          deals.push({ siteId: site.id, siteName: site.name, title, url, score: 1 + scoreText(title, site.keywords || []), foundAt: new Date().toISOString() });
        }
      }

      for (const anchor of anchors) {
        // '남은 시간 1일 5시간 59분'처럼 계속 바뀌는 글자는 빼야 같은 특가를 새 특가로 착각하지 않는다
        const title = normalizeWhitespace([anchor.text, anchor.title, anchor.aria, anchor.alt].join(" ").replace(/남은 ?시간\s*(\d+\s*(일|시간|분|초)\s*)+/g, " ").replace(/\b\d{1,2}:\d{2}:\d{2}\b/g, " "));
        const href = anchor.href || parseOnclickUrl(anchor.onclick);
        const dealUrl = absoluteUrl(href, url);
        const score = scoreText(`${title} ${dealUrl} ${anchor.onclick}`, site.keywords || []);
        if (!title || !dealUrl || score === 0) continue;

        deals.push({
          siteId: site.id,
          siteName: site.name,
          title,
          url: dealUrl,
          score,
          foundAt: new Date().toISOString()
        });
      }
    }
  } finally {
    await browser.close();
  }

  return dedupeDeals(deals);
}

function dedupeDeals(deals) {
  const seen = new Set();
  return deals.filter((deal) => {
    const key = `${deal.siteId}:${deal.url}:${deal.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function parseOnclickUrl(onclick) {
  const match = String(onclick || "").match(/['"]([^'"]+\.(?:do|html|php|asp|aspx|jsp|json|htm|mrt|com|kr)[^'"]*)['"]/i);
  return match?.[1] || "";
}

export async function scrapeSite(site) {
  let playwright;
  try {
    playwright = await import("playwright");
  } catch {
    throw new Error("Playwright is not installed. Run `npm install` first.");
  }

  return scrapeWithPlaywright(site, playwright.chromium);
}
