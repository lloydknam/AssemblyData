// 클사무관의 국회터미널 프록시
// - GET /raw/{API코드}?age=22&pIndex=1&pSize=100
// - 허용 목록(allow.json)에 있는 API만 통과
// - 응답은 KV에 캐시 (기본 6시간)
// - IP별 분당 호출 제한, 허용된 사이트에서 온 요청만 CORS 허용
// - 키(ASSEMBLY_KEY)는 secret에만 두고 응답에 넣지 않는다

import ALLOW from "../allow.json";

const BASE = "https://open.assembly.go.kr/portal/openapi/";
const TTL = 60 * 60 * 6;
const PER_MIN = 120; // 원본 호출(캐시 미스)만 센다
const ALLOWED = new Set(ALLOW);

function corsHeaders(origin, env) {
  const list = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim());
  const ok = list.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin : list[0],
    "Access-Control-Allow-Methods": "GET",
    "Vary": "Origin",
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

// 분당 호출 제한: KV 쓰기 한도(무료 1,000회/일)를 아끼려고 인스턴스 메모리에서 센다 (대략적인 제한)
const HITS = new Map();
function rateLimited(env, ip) {
  const minute = Math.floor(Date.now() / 60000);
  const key = `${ip}:${minute}`;
  const n = (HITS.get(key) || 0) + 1;
  HITS.set(key, n);
  if (HITS.size > 5000) for (const k of HITS.keys()) if (!k.endsWith(`:${minute}`)) HITS.delete(k);
  return n > PER_MIN;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env);

    if (request.method !== "GET") return json({ error: "method" }, 405, cors);
    if (url.pathname === "/health") return json({ ok: true }, 200, cors);

    // 국회 원문 상세: 접수정보·제안이유(AJAX)·첨부파일 링크를 한 번에 수집
    if (url.pathname === "/bill-detail") {
      const billId = (url.searchParams.get("billId") || "").trim();
      if (!/^PRC_[A-Za-z0-9]+$/.test(billId)) return json({ error: "invalid_bill_id" }, 400, cors);
      if (rateLimited(env, request.headers.get("CF-Connecting-IP") || "anon")) return json({ error: "rate_limited" }, 429, cors);
      const base = "https://likms.assembly.go.kr";
      const pageUrl = new URL("/bill/bi/billDetailPage.do", base);
      pageUrl.searchParams.set("billId", billId);
      pageUrl.searchParams.set("currMenuNo", "2600044");
      const headers = { "User-Agent": "Mozilla/5.0", "Accept-Language": "ko-KR,ko;q=0.9" };
      const pageResp = await fetch(pageUrl, { headers });
      if (!pageResp.ok) return json({ error: "bill_page_unavailable", status: pageResp.status }, 502, cors);
      const pageHtml = await pageResp.text();
      const cookieLines = pageResp.headers.getSetCookie ? pageResp.headers.getSetCookie() : [(pageResp.headers.get("set-cookie") || "")];
      const cookies = cookieLines.map(x => x.split(";")[0]).filter(Boolean).join("; ");
      const decode = s => s
        .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"')
        .replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
      const strip = s => decode(s.replace(/<script\b[\s\S]*?<\/script>/gi, "").replace(/<style\b[\s\S]*?<\/style>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p\s*>/gi, "\n").replace(/<[^>]+>/g, " ")).replace(/[ \t]+/g, " ").replace(/\n[ \t]+/g, "\n").trim();
      const hidden = {};
      for (const m of pageHtml.matchAll(/<input\b([^>]*type=["']hidden["'][^>]*)>/gi)) {
        const attrs = m[1];
        const name = (attrs.match(/\bname=["']([^"']+)["']/i) || [])[1];
        const value = (attrs.match(/\bvalue=["']([^"']*)["']/i) || [])[1] || "";
        if (name) hidden[name] = decode(value);
      }
      if (!hidden.billId) hidden.billId = billId;
      const infoUrl = new URL("/bill/bi/bill/detail/billInfo.do", base);
      const infoResp = await fetch(infoUrl, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "Referer": pageUrl.toString(), ...(cookies ? { "Cookie": cookies } : {}) },
        body: new URLSearchParams(hidden).toString()
      });
      if (!infoResp.ok) return json({ error: "bill_info_unavailable", status: infoResp.status }, 502, cors);
      const fragment = await infoResp.text();
      const reasonMatch = fragment.match(/<pre\b[^>]*id=["']prntSummary["'][^>]*>([\s\S]*?)<\/pre>/i);
      const reason = reasonMatch ? strip(reasonMatch[1]).replace(/\n{3,}/g, "\n\n") : "";
      const getCell = (cls) => {
        const row = pageHtml.match(/<tr\b[^>]*id=["']insc-rcp-row["'][^>]*>([\s\S]*?)<\/tr>/i)?.[1] || pageHtml;
        const cell = row.match(new RegExp('<td\\b[^>]*class=["\\\'][^"\\\']*' + cls + '[^"\\\']*["\\\'][^>]*>([\\s\\S]*?)<\\/td>', "i"))?.[1] || "";
        return strip(cell.replace(/<span\b[^>]*>/gi, "").replace(/<\/span>/gi, ""));
      };
      const title = strip((pageHtml.match(/<h3\b[^>]*class=["'][^"']*detailh3[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i) || [])[1] || "");
      const billNo = getCell("billNo") || hidden.billNo || "";
      const proposer = getCell("proposer");
      const proposalDate = getCell("proposeDt");
      const session = getCell("sessionTitle");
      const rowHtml = pageHtml.match(/<tr\b[^>]*id=["']insc-rcp-row["'][^>]*>([\s\S]*?)<\/tr>/i)?.[1] || "";
      const docCell = rowHtml.match(/<td\b[^>]*class=["'][^"']*\bdoc\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i)?.[1] || "";
      const attachments = [];
      for (const m of docCell.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
        const attrs = m[1], inner = m[2];
        const rawHref = decode((attrs.match(/\bhref=["']([^"']*)["']/i) || [])[1] || "");
        const rawTitle = decode((attrs.match(/\btitle=["']([^"']*)["']/i) || [])[1] || "");
        const path = rawHref.startsWith("javascript:") ? (rawHref.match(/['"]([^'"]+)['"]/) || [])[1] : rawHref;
        if (!path || path === "#" || path === "javascript:;" || !path.startsWith("/")) continue;
        const label = strip(rawTitle || inner).replace(/\([^)]*다운로드\)\s*$/, "").replace(/^의안접수정보\s*/, "").trim();
        const ext = /pdf/i.test(rawTitle + " " + inner) ? "pdf" : /hwp|한글/i.test(rawTitle + " " + inner) ? "hwp" : "";
        const filename = (label || "의안원문") + (ext && !new RegExp("\\." + ext + "$", "i").test(label) ? "." + ext : "");
        const downloadUrl = new URL("/bill-file", url.origin);
        downloadUrl.searchParams.set("path", path);
        downloadUrl.searchParams.set("name", filename);
        attachments.push({ filename, type: ext || "file", url: downloadUrl.toString() });
      }
      return json({ billId, billNo, title, proposer, proposalDate, session, proposalReason: reason, attachments }, 200, { ...cors, "Cache-Control": "public, max-age=300" });
    }

    // 국회 의안 원문 첨부파일 프록시. 외부 URL은 받지 않고 LIKMS의 상대경로만 허용.
    if (url.pathname === "/bill-file") {
      const path = url.searchParams.get("path") || "";
      const name = (url.searchParams.get("name") || "bill-attachment").replace(/[\r\n"]/g, " ").slice(0, 160);
      if (!/^\/filegate\/[A-Za-z0-9/_\-.?=&%]+$/.test(path)) return json({ error: "invalid_file_path" }, 400, cors);
      if (rateLimited(env, request.headers.get("CF-Connecting-IP") || "anon")) return json({ error: "rate_limited" }, 429, cors);
      const source = await fetch(new URL(path, "https://likms.assembly.go.kr"), { headers: { "User-Agent": "Mozilla/5.0", "Referer": "https://likms.assembly.go.kr/bill/bi/billDetailPage.do" } });
      if (!source.ok) return json({ error: "attachment_unavailable", status: source.status }, 502, cors);
      const ext = (name.match(/\.(pdf|hwp|hwpx)$/i) || [])[1] || "bin";
      const mime = ext.toLowerCase() === "pdf" ? "application/pdf" : ext.toLowerCase() === "hwp" ? "application/x-hwp" : ext.toLowerCase() === "hwpx" ? "application/vnd.hancom.hwpx" : "application/octet-stream";
      const disposition = url.searchParams.get("download") === "0" && ext.toLowerCase() === "pdf" ? "inline" : "attachment";
      return new Response(source.body, { status: 200, headers: { ...cors, "Content-Type": mime, "Content-Disposition": disposition + "; filename=attachment." + ext + "; filename*=UTF-8''" + encodeURIComponent(name), "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" } });
    }

    // 국회 의안정보시스템 첨부 PDF를 찾아 프록시한다. billId는 PRC_ 식별자만 허용.
    if (url.pathname === "/bill-pdf") {
      const billId = (url.searchParams.get("billId") || "").trim();
      if (!/^PRC_[A-Za-z0-9]+$/.test(billId)) return json({ error: "invalid_bill_id" }, 400, cors);
      if (rateLimited(env, request.headers.get("CF-Connecting-IP") || "anon")) return json({ error: "rate_limited" }, 429, cors);
      const pageUrl = new URL("https://likms.assembly.go.kr/bill/bi/billDetailPage.do");
      pageUrl.searchParams.set("billId", billId);
      pageUrl.searchParams.set("currMenuNo", "2600044");
      const page = await fetch(pageUrl.toString(), { headers: { "User-Agent": "Mozilla/5.0", "Accept-Language": "ko-KR,ko;q=0.9" } });
      if (!page.ok) return json({ error: "bill_page_unavailable", status: page.status }, 502, cors);
      const html = await page.text();
      const anchors = [...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)].map(m => m[0]);
      const decode = s => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'");
      let fileUrl = null;
      let filename = "bill-original.pdf";
      for (const a of anchors) {
        const title = decode((a.match(/title\s*=\s*["']([^"']*)["']/i) || [])[1] || "");
        const text = decode(a.replace(/<[^>]+>/g, " "));
        const href = decode((a.match(/href\s*=\s*["']([^"']*)["']/i) || [])[1] || "");
        if (!/pdf/i.test(title + " " + text)) continue;
        const path = href.match(/['"]([^'"]+)['"]/)?.[1] || href;
        if (!path || path === "#" || path.startsWith("javascript:;")) continue;
        fileUrl = new URL(path, "https://likms.assembly.go.kr").toString();
        filename = (title || text || filename).replace(/[\r\n"]/g, " ").trim();
        break;
      }
      if (!fileUrl) return json({ error: "pdf_not_attached" }, 404, cors);
      const pdf = await fetch(fileUrl, { headers: { "User-Agent": "Mozilla/5.0", "Referer": pageUrl.toString() } });
      if (!pdf.ok) return json({ error: "pdf_download_failed", status: pdf.status }, 502, cors);
      const disposition = url.searchParams.get("download") === "1" ? "attachment" : "inline";
      const safeName = (filename.toLowerCase().endsWith(".pdf") ? filename : filename + ".pdf").replace(/[^가-힣A-Za-z0-9._() -]/g, "_");
      return new Response(pdf.body, { status: 200, headers: {
        ...cors,
        "Content-Type": "application/pdf",
        "Content-Disposition": disposition + "; filename=bill-original.pdf; filename*=UTF-8''" + encodeURIComponent(safeName),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff"
      }});
    }

    // 법제처 법령 검색 (소관부처 매핑용). 키(LAW_OC)는 secret에만 둔다.
    if (url.pathname === "/law") {
      if (rateLimited(env, request.headers.get("CF-Connecting-IP") || "anon")) {
        return json({ error: "rate_limited" }, 429, cors);
      }
      const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
      if (!q || !env.LAW_OC) return json({ error: "bad_request" }, 400, cors);
      const r = await fetch(`https://www.law.go.kr/DRF/lawSearch.do?OC=${encodeURIComponent(env.LAW_OC)}&target=law&type=XML&display=20&query=${encodeURIComponent(q)}`);
      const xml = await r.text();
      const laws = [...xml.matchAll(/<law id="\d+">([\s\S]*?)<\/law>/g)].map(mm => {
        const g = tag => ((mm[1].match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`)) || [])[1] || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, "").trim();
        return { 법령명: g("법령명한글"), 소관부처: g("소관부처명"), 법령구분: g("법령구분명"), 시행일자: g("시행일자"), 공포일자: g("공포일자") };
      });
      const total = Number((xml.match(/<totalCnt>(\d+)<\/totalCnt>/) || [])[1] || 0);
      return json({ total, laws }, 200, { ...cors, "Cache-Control": "max-age=3600" });
    }

    const m = url.pathname.match(/^\/raw\/([A-Za-z0-9_]+)$/);
    if (!m) return json({ error: "not_found" }, 404, cors);
    const code = m[1];
    if (!ALLOWED.has(code)) return json({ error: "not_allowed" }, 403, cors);

    const age = url.searchParams.get("age") || "22";
    const pIndex = Math.max(1, Number(url.searchParams.get("pIndex") || 1));
    const pSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pSize") || 100)));
    // 그 밖의 요청인자(예: DATE, UNIT_CD)는 그대로 전달한다. 키 이름은 영문·숫자·_만 허용.
    const extra = [];
    for (const [k, v] of url.searchParams) {
      if (["age", "pindex", "psize"].includes(k.toLowerCase())) continue;
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(k) || v.length > 200) return json({ error: "bad_param" }, 400, cors);
      if (["KEY", "TYPE"].includes(k.toUpperCase())) continue;
      extra.push([k, v]);
    }
    extra.sort();
    const cacheKey = `raw:${code}:${age}:${pIndex}:${pSize}:${extra.map(([k, v]) => k + "=" + v).join("&")}`;

    const okHeaders = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=600", ...cors };
    // 1) 엣지 캐시 (KV 읽기·쓰기를 아낀다)
    const edge = caches.default;
    const edgeKey = new Request(`https://cache.assembly-terminal/${encodeURIComponent(cacheKey)}`);
    const eh = await edge.match(edgeKey);
    if (eh) return new Response(await eh.text(), { headers: { ...okHeaders, "X-Cache": "EDGE" } });
    // 2) KV 캐시
    let hit = null;
    try { hit = await env.CACHE.get(cacheKey); } catch (e) { /* KV 한도 초과 등: 그냥 원본을 묻는다 */ }
    if (hit) {
      await edge.put(edgeKey, new Response(hit, { headers: { "Cache-Control": `max-age=${TTL}` } }));
      return new Response(hit, { headers: { ...okHeaders, "X-Cache": "HIT" } });
    }
    // 3) 원본 호출만 횟수를 센다
    if (rateLimited(env, request.headers.get("CF-Connecting-IP") || "anon")) {
      return json({ error: "rate_limited" }, 429, cors);
    }

    const q = new URLSearchParams({ KEY: env.ASSEMBLY_KEY, Type: "json", pIndex: String(pIndex), pSize: String(pSize) });
    q.set("AGE", age); // 의안 계열 API는 AGE가 필요하고, 나머지는 무시한다
    for (const [k, v] of extra) q.set(k, v);
    const upstream = await fetch(`${BASE}${code}?${q}`, { headers: { "User-Agent": "Mozilla/5.0 assembly-terminal" } });
    const text = await upstream.text();
    if (!upstream.ok) return json({ error: "upstream", status: upstream.status }, 502, cors);

    // 오류 응답은 캐시하지 않는다
    if (!text.includes('"INFO-000"') && !text.includes('"INFO-200"')) {
      return new Response(text, { status: 502, headers: { "Content-Type": "application/json; charset=utf-8", ...cors } });
    }
    await edge.put(edgeKey, new Response(text, { headers: { "Cache-Control": `max-age=${TTL}` } }));
    try { await env.CACHE.put(cacheKey, text, { expirationTtl: TTL }); } catch (e) { /* KV 쓰기 한도 초과: 엣지 캐시만 쓴다 */ }
    return new Response(text, { headers: { ...okHeaders, "X-Cache": "MISS" } });
  },
};
