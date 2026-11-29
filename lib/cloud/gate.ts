import { NextRequest, NextResponse } from "next/server";
import { GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { readIdentity, sessionCookie } from "./session";
import { isInstitutionWorkspace } from "./workspace-mode";

const largeDatasets = new Set(["/campus/study.json", "/campus/osm-raw.json"]);
const assets = new S3Client({});
const publicRoutes = new Set(["/api/health", "/api/auth/login", "/api/auth/callback", "/api/auth/logout", "/api/auth/session"]);
const publicData = new Set(["/api/climate", "/api/search", "/api/urban", "/api/campus-forecast"]);
const publicFiles = new Set([
  "/climate-reference-v2.json", "/reference-data.json", "/ClimateEvidenceRegistry.sol",
  "/favicon.svg", "/globe-land.json", "/land.geojson",
]);

async function downloadReference(path: string, method: string) {
  const Bucket = process.env.TERRATRACE_ASSETS_BUCKET;
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  if (!Bucket) return new NextResponse("Campus datasets are unavailable.", { status: 503, headers });
  const object = { Bucket, Key: path.slice(1) };
  const command = method === "HEAD" ? new HeadObjectCommand(object) : new GetObjectCommand(object);
  try {
    return NextResponse.redirect(await getSignedUrl(assets, command, { expiresIn: 120 }), { headers });
  } catch (error) {
    console.error("Campus dataset signing failed", error instanceof Error ? error.name : "Unknown");
    return new NextResponse("Campus datasets are temporarily unavailable.", { status: 503, headers });
  }
}

export async function cloudGate(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (publicRoutes.has(path)) return NextResponse.next();

  const readOnly = request.method === "GET" || request.method === "HEAD";
  if (largeDatasets.has(path)) {
    if (!readOnly) return new NextResponse(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    return downloadReference(path, request.method);
  }
  if (readOnly && path === "/" && !request.nextUrl.searchParams.has("view") &&
      !isInstitutionWorkspace(request.nextUrl.search) && request.nextUrl.searchParams.get("mode") !== "demo") {
    return NextResponse.redirect(new URL("/signin", process.env.TERRATRACE_ORIGIN || request.url), {
      headers: { "Cache-Control": "no-store" },
    });
  }
  if (readOnly && (
    path === "/signin" ||
    (path === "/" && !isInstitutionWorkspace(request.nextUrl.search)) ||
    publicData.has(path) || publicFiles.has(path) || path.startsWith("/_next/static/") ||
    /^\/(campus|campus-demand|examples|urban)\/[a-zA-Z0-9_.\/-]+\.(json|csv|txt|md)$/.test(path)
  )) return NextResponse.next();

  if (await readIdentity(request.cookies.get(sessionCookie)?.value)) return NextResponse.next();
  if (path === "/" && isInstitutionWorkspace(request.nextUrl.search)) {
    return NextResponse.redirect(new URL("/signin", process.env.TERRATRACE_ORIGIN || request.url), {
      headers: { "Cache-Control": "no-store" },
    });
  }
  if (path.startsWith("/api/")) {
    return NextResponse.json({ error: "Sign in to continue." }, {
      status: 401, headers: { "Cache-Control": "no-store" },
    });
  }
  const origin = process.env.TERRATRACE_ORIGIN;
  if (!origin) return new NextResponse("Cloud deployment is not configured.", { status: 503 });
  const login = new URL("/api/auth/login", origin);
  login.searchParams.set("returnTo", path + request.nextUrl.search);
  return NextResponse.redirect(login, { headers: { "Cache-Control": "no-store" } });
}

