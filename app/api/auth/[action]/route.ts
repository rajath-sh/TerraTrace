import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { loginCookie, readIdentity, secureCookie, sessionCookie } from "@/lib/cloud/session";
import { institutionMode } from "@/lib/cloud/workspace-mode";

function config() {
  const origin = process.env.TERRATRACE_ORIGIN;
  const domain = process.env.TERRATRACE_COGNITO_URL;
  const client = process.env.TERRATRACE_CLIENT_ID;
  return process.env.TERRATRACE_CLOUD === "1" && origin && domain && client ? {
    origin, domain, client, callback: new URL("/api/auth/callback", origin).href,
  } : null;
}

function redirectTo(url: URL) {
  return NextResponse.redirect(url, { status: 303, headers: {
    "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  } });
}

function safeReturn(value: string | null, origin: string) {
  const fallback = "/?mode=" + institutionMode;
  if (!value?.startsWith("/") || value.length > 1024) return fallback;
  const target = new URL(value, origin);
  if (target.origin !== origin || target.pathname !== "/") return fallback;
  target.searchParams.set("mode", institutionMode);
  return target.pathname + target.search;
}

type RouteContext = { params: Promise<{ action: string }> };
export async function GET(request: NextRequest, { params }: RouteContext) {
  const settings = config();
  if (!settings) return new Response(null, { status: 404 });
  const { action } = await params;
  const query = request.nextUrl.searchParams;
  if (action === "login") {
    const state = randomBytes(24).toString("base64url");
    const nonce = randomBytes(24).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const target = new URL("/oauth2/authorize", settings.domain);
    target.search = new URLSearchParams({
      client_id: settings.client, redirect_uri: settings.callback, response_type: "code",
      scope: "openid", state, nonce, code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    }).toString();
    const response = redirectTo(target);
    const returnTo = safeReturn(query.get("returnTo"), settings.origin);
    response.cookies.set(loginCookie, Buffer.from(JSON.stringify({ state, nonce, verifier, returnTo })).toString("base64url"), {
      ...secureCookie, maxAge: 600,
    });
    return response;
  }

  if (action !== "callback") return new Response(null, { status: 404 });
  const failure = new NextResponse("Sign-in could not be completed. Reopen TerraTrace or contact your institution administrator.", {
    status: 403, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
  failure.cookies.set(loginCookie, "", { ...secureCookie, maxAge: 0 });
  try {
    const pending = JSON.parse(Buffer.from(request.cookies.get(loginCookie)?.value ?? "", "base64url").toString());
    const code = query.get("code");
    if (!code || !pending.state || pending.state !== query.get("state") || !pending.nonce || !pending.verifier) return failure;
    const result = await fetch(new URL("/oauth2/token", settings.domain), {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code", client_id: settings.client, redirect_uri: settings.callback,
        code, code_verifier: pending.verifier,
      }),
    });
    if (!result.ok) return failure;
    const { id_token } = await result.json() as { id_token?: unknown };
    if (typeof id_token !== "string" || !await readIdentity(id_token, pending.nonce)) return failure;
    const response = redirectTo(new URL(safeReturn(pending.returnTo, settings.origin), settings.origin));
    response.cookies.set(loginCookie, "", { ...secureCookie, maxAge: 0 });
    response.cookies.set(sessionCookie, id_token, { ...secureCookie, maxAge: 3600 });
    return response;
  } catch {
    return failure;
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const settings = config();
  const { action } = await params;
  if (!settings || (action !== "logout" && action !== "session")) return new Response(null, { status: 404 });
  if (request.headers.get("origin") !== settings.origin) return new Response(null, { status: 403 });
  if (action === "session") {
    const headers = { "Cache-Control": "no-store" };
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
      return new Response(null, { status: 415, headers });
    }
    const payload = await request.json().catch(() => null) as { token?: unknown } | null;
    const token = payload?.token;
    if (typeof token !== "string" || token.length > 3700 || !await readIdentity(token)) {
      return new Response(null, { status: 401, headers });
    }
    const response = new NextResponse(null, { status: 204, headers });
    response.cookies.set(sessionCookie, token, { ...secureCookie, maxAge: 3600 });
    return response;
  }
  const target = new URL("/logout", settings.domain);
  target.search = new URLSearchParams({
    client_id: settings.client, logout_uri: new URL("/", settings.origin).href,
  }).toString();
  const response = redirectTo(target);
  response.cookies.set(sessionCookie, "", { ...secureCookie, maxAge: 0 });
  response.cookies.set(loginCookie, "", { ...secureCookie, maxAge: 0 });
  return response;
}
