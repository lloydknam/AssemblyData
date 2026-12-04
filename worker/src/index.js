// 클사무관의 국회터미널 프록시
// - GET /raw/{API코드}?age=22&pIndex=1&pSize=100
// - 허용 목록(allow.json)에 있는 API만 통과
// - 응답은 KV에 캐시 (기본 6시간)
// - IP별 분당 호출 제한, 허용된 사이트에서 온 요청만 CORS 허용
// - 키(ASSEMBLY_KEY)는 secret에만 두고 응답에 넣지 않는다

import ALLOW from "../allow.json";

const BASE = "https://open.assembly.go.kr/portal/openapi/";
const TTL = 60 * 60 * 6;
const PER_MIN = 60;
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

async function rateLimited(env, ip) {
  const minute = Math.floor(Date.now() / 60000);
  const key = `rl:${ip}:${minute}`;
  const n = Number((await env.CACHE.get(key)) || 0) + 1;
  await env.CACHE.put(key, String(n), { expirationTtl: 120 });
  return n > PER_MIN;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env);

    if (request.method !== "GET") return json({ error: "method" }, 405, cors);
    if (url.pathname === "/health") return json({ ok: true }, 200, cors);

    // 법제처 법령 검색 (소관부처 매핑용). 키(LAW_OC)는 secret에만 둔다.
    if (url.pathname === "/law") {
      if (await rateLimited(env, request.headers.get("CF-Connecting-IP") || "anon")) {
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

    if (await rateLimited(env, request.headers.get("CF-Connecting-IP") || "anon")) {
      return json({ error: "rate_limited" }, 429, cors);
    }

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

    const hit = await env.CACHE.get(cacheKey);
    if (hit) return new Response(hit, { headers: { "Content-Type": "application/json; charset=utf-8", "X-Cache": "HIT", ...cors } });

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
    await env.CACHE.put(cacheKey, text, { expirationTtl: TTL });
    return new Response(text, { headers: { "Content-Type": "application/json; charset=utf-8", "X-Cache": "MISS", ...cors } });
  },
};
