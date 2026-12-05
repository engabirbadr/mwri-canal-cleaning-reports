const APP_ORIGIN = "https://engabirbadr.github.io";
const APP_URL = APP_ORIGIN + "/mwri-canal-cleaning-reports/";
const REPO_OWNER = "engabirbadr";
const REPO_NAME = "mwri-canal-cleaning-reports";
const REPORT_PATH = "manager-report.json";
const API_VERSION = "2022-11-28";

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers }
});

function corsHeaders(origin) {
  if (origin !== APP_ORIGIN) return {};
  return {
    "Access-Control-Allow-Origin": APP_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function base64url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function decodeBase64url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
function randomState() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}
function getCookie(request, name) {
  const cookie = request.headers.get("Cookie") || "";
  const part = cookie.split(";").map(x => x.trim()).find(x => x.startsWith(name + "="));
  return part ? part.slice(name.length + 1) : "";
}
async function hmacKey(env) {
  const material = env.GITHUB_OAUTH_CLIENT_SECRET + "|" + env.GITHUB_REPO_TOKEN + "|MWRI-CANAL-PUBLISHER-SESSION-V1";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  return crypto.subtle.importKey("raw", digest, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function createSession(env, username) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { sub: username, iat: now, exp: now + 30 * 24 * 60 * 60, aud: "mwri-canal-publisher" };
  const body = base64url(new TextEncoder().encode(JSON.stringify(payload)));
  const data = "v1." + body;
  const key = await hmacKey(env);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
  return data + "." + base64url(signature);
}
async function verifySession(env, token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || parts[0] !== "v1") return null;
    const key = await hmacKey(env);
    const valid = await crypto.subtle.verify("HMAC", key, decodeBase64url(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(decodeBase64url(parts[1])));
    if (payload.sub !== REPO_OWNER || payload.aud !== "mwri-canal-publisher" || !payload.exp || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

async function startLogin(request, env) {
  if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CLIENT_SECRET) return new Response("إعداد تسجيل الدخول غير مكتمل على خدمة النشر.", { status: 503 });
  const state = randomState();
  const callback = new URL("/auth/callback", new URL(request.url).origin).toString();
  const authorize = new URL("https://github.com/login/oauth/authorize");
  authorize.searchParams.set("client_id", env.GITHUB_OAUTH_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", callback);
  authorize.searchParams.set("scope", "read:user");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("allow_signup", "false");
  return new Response(null, {
    status: 302,
    headers: {
      "Location": authorize.toString(),
      "Set-Cookie": "mwri_oauth_state=" + state + "; Max-Age=300; Path=/auth/callback; Secure; HttpOnly; SameSite=Lax",
      "Cache-Control": "no-store"
    }
  });
}
async function finishLogin(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expectedState = getCookie(request, "mwri_oauth_state");
  const clearState = "mwri_oauth_state=; Max-Age=0; Path=/auth/callback; Secure; HttpOnly; SameSite=Lax";
  if (!code || !state || !expectedState || state !== expectedState) {
    return new Response("فشل التحقق الأمني لتسجيل الدخول. ابدئي تسجيل الدخول مرة أخرى.", { status: 400, headers: { "Set-Cookie": clearState } });
  }
  const callback = new URL("/auth/callback", url.origin).toString();
  const exchange = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Accept": "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: env.GITHUB_OAUTH_CLIENT_ID, client_secret: env.GITHUB_OAUTH_CLIENT_SECRET, code, redirect_uri: callback })
  });
  const tokenResult = await exchange.json().catch(() => ({}));
  if (!exchange.ok || !tokenResult.access_token) {
    return new Response("تعذر إكمال تسجيل الدخول إلى GitHub. راجعي إعداد OAuth ثم حاولي مرة أخرى.", { status: 502, headers: { "Set-Cookie": clearState } });
  }
  const profileResponse = await fetch("https://api.github.com/user", {
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + tokenResult.access_token,
      "X-GitHub-Api-Version": API_VERSION,
      "User-Agent": "MWRI-Canal-Cleaning-Publisher"
    }
  });
  const profile = await profileResponse.json().catch(() => ({}));
  if (!profileResponse.ok || profile.login !== REPO_OWNER) {
    return new Response("هذا الحساب غير مصرح له بنشر تقرير عقود التطهيرات.", { status: 403, headers: { "Set-Cookie": clearState } });
  }
  const session = await createSession(env, profile.login);
  return new Response(null, {
    status: 302,
    headers: {
      "Location": APP_URL + "#publisher_session=" + encodeURIComponent(session),
      "Set-Cookie": clearState,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer"
    }
  });
}

async function publishReport(request, env) {
  const origin = request.headers.get("Origin") || "";
  if (origin !== APP_ORIGIN) return json({ ok: false, message: "مصدر الطلب غير مسموح." }, 403);
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const session = await verifySession(env, token);
  if (!session) return json({ ok: false, message: "انتهت جلسة النشر أو لم يتم تسجيل الدخول. سجّلي الدخول إلى GitHub مرة أخرى." }, 401);
  if (!env.GITHUB_REPO_TOKEN) return json({ ok: false, message: "مفتاح النشر غير مضبوط في خدمة النشر." }, 503);
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > 2_000_000) return json({ ok: false, message: "حجم التقرير أكبر من الحد المسموح." }, 413);

  let report;
  try { report = await request.json(); }
  catch { return json({ ok: false, message: "بيانات التقرير ليست بصيغة JSON صحيحة." }, 400); }
  if (!report || report.project !== "canal-cleaning-contracts" ||
      !Array.isArray(report.contracts) || !Array.isArray(report.administrations) ||
      !Array.isArray(report.alerts) || !Array.isArray(report.statusDistribution)) {
    return json({ ok: false, message: "هيكل تقرير عقود التطهيرات غير مكتمل." }, 400);
  }
  if (report.contracts.length > 5000 || report.administrations.length > 32) return json({ ok: false, message: "عدد السجلات يتجاوز الحد المسموح." }, 413);

  const apiUrl = "https://api.github.com/repos/" + REPO_OWNER + "/" + REPO_NAME + "/contents/" + REPORT_PATH;
  const headers = {
    "Accept": "application/vnd.github+json",
    "Authorization": "Bearer " + env.GITHUB_REPO_TOKEN,
    "X-GitHub-Api-Version": API_VERSION,
    "User-Agent": "MWRI-Canal-Cleaning-Publisher"
  };
  const current = await fetch(apiUrl + "?ref=main", { headers });
  let existingSha = null;
  if (current.ok) {
    const currentFile = await current.json();
    existingSha = currentFile.sha || null;
  } else if (current.status !== 404) {
    const detail = await current.json().catch(() => ({}));
    return json({ ok: false, message: detail.message || "تعذر قراءة ملف تقرير المدير من GitHub." }, 502);
  }

  const published = { ...report, published: true, viewOnly: true, publishedAt: new Date().toISOString(), publishedBy: session.sub };
  const encoded = new TextEncoder().encode(JSON.stringify(published, null, 2));
  const content = base64url(encoded).replace(/-/g, "+").replace(/_/g, "/");
  const paddedContent = content + "=".repeat((4 - content.length % 4) % 4);
  const payload = { message: "Publish manager canal-cleaning report " + String(report.period || ""), content: paddedContent, branch: "main" };
  if (existingSha) payload.sha = existingSha;

  const update = await fetch(apiUrl, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const result = await update.json().catch(() => ({}));
  if (!update.ok) return json({ ok: false, message: result.message || "فشل تحديث ملف تقرير المدير في GitHub." }, 502);

  return json({
    ok: true,
    message: "تم تحديث تقرير المدير بنجاح.",
    publishedAt: published.publishedAt,
    contractCount: published.contracts.length,
    administrationCount: published.administrations.length,
    url: "https://engabirbadr.github.io/mwri-canal-cleaning-reports/manager.html"
  }, 200, corsHeaders(origin));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "mwri-canal-publisher", configured: !!(env.GITHUB_OAUTH_CLIENT_ID && env.GITHUB_OAUTH_CLIENT_SECRET && env.GITHUB_REPO_TOKEN) });
    }
    if (url.pathname === "/auth/start" && request.method === "GET") return startLogin(request, env);
    if (url.pathname === "/auth/callback" && request.method === "GET") return finishLogin(request, env);
    if (url.pathname === "/api/publish" && request.method === "OPTIONS") {
      if (origin !== APP_ORIGIN) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (url.pathname === "/api/publish" && request.method === "POST") {
      try {
        const response = await publishReport(request, env);
        const responseHeaders = new Headers(response.headers);
        Object.entries(corsHeaders(origin)).forEach(([key, value]) => responseHeaders.set(key, value));
        return new Response(response.body, { status: response.status, headers: responseHeaders });
      } catch {
        return json({ ok: false, message: "حدث خطأ غير متوقع في خدمة النشر." }, 500, corsHeaders(origin));
      }
    }
    return json({ ok: false, message: "المسار غير موجود." }, 404);
  }
};
