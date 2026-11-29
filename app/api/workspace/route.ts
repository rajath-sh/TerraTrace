import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NextRequest, NextResponse } from "next/server";
import { readIdentity, sessionCookie } from "@/lib/cloud/session";
import { institutionMode, workspaceHeader } from "@/lib/cloud/workspace-mode";

const s3 = new S3Client({ requestChecksumCalculation: "WHEN_REQUIRED" });
const headers = { "Cache-Control": "no-store" };
const expiresIn = 120;
// Campus plans carry complete frozen source bundles, including imported studies.
const maxBytes = 128 * 1024 * 1024;
const keyPattern = /^(receipts|campus-saved-plans-v1|campus-passport-draft-v1|(strategies|survey):[a-zA-Z0-9_.-]{1,100})$/;

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers });
}

async function workspace(request: NextRequest) {
  const Bucket = process.env.TERRATRACE_WORKSPACE_BUCKET;
  if (process.env.TERRATRACE_CLOUD !== "1" || !Bucket) return error("Storage is unavailable.", 404);
  const identity = await readIdentity(request.cookies.get(sessionCookie)?.value);
  if (!identity) return error("Sign in to continue.", 401);
  if (request.headers.get(workspaceHeader) !== institutionMode) {
    return error("Open the institution workspace to use private storage.", 403);
  }
  const record = request.nextUrl.searchParams.get("key");
  if (!record || !keyPattern.test(record)) return error("Invalid workspace record.", 400);
  return { Bucket, Key: `workspaces/${identity.tenant}/${identity.user}/${record}.json` };
}

export async function GET(request: NextRequest) {
  const object = await workspace(request);
  if (object instanceof Response) return object;
  try {
    const saved = await s3.send(new HeadObjectCommand(object));
    if (!saved.ETag) throw new Error("Incomplete S3 response.");
    const url = await getSignedUrl(s3, new GetObjectCommand({
      ...object, VersionId: saved.VersionId, ResponseCacheControl: "no-store",
    }), { expiresIn });
    return NextResponse.json({ url, etag: saved.ETag }, { headers });
  } catch (exception) {
    if (exception instanceof S3ServiceException && exception.$metadata.httpStatusCode === 404) {
      return new Response(null, { status: 204, headers });
    }
    console.error("Workspace read failed", exception instanceof Error ? exception.name : "Unknown");
    return error("Saved data is temporarily unavailable.", 503);
  }
}

export async function PUT(request: NextRequest) {
  const object = await workspace(request);
  if (object instanceof Response) return object;
  if (request.headers.get("origin") !== process.env.TERRATRACE_ORIGIN) return error("Origin is not allowed.", 403);
  const version = request.headers.get("if-match");
  const creating = request.headers.get("if-none-match") === "*";
  if (creating ? version !== null : !version || !/^"[a-f0-9-]{1,64}"$/i.test(version)) {
    return error("A workspace version is required.", 428);
  }
  const size = request.nextUrl.searchParams.get("size") ?? "";
  if (!/^[1-9][0-9]{0,8}$/.test(size)) return error("Invalid record size.", 400);
  if (Number(size) > maxBytes) return error("Record is too large. Export a copy.", 413);

  try {
    const url = await getSignedUrl(s3, new PutObjectCommand({
      ...object, ContentLength: Number(size), ContentType: "application/json",
      ...(creating ? { IfNoneMatch: "*" } : { IfMatch: version! }),
    }), { expiresIn, signableHeaders: new Set(["content-length", "content-type"]) });
    return NextResponse.json({ url }, { headers });
  } catch (exception) {
    console.error("Workspace write failed", exception instanceof Error ? exception.name : "Unknown");
    return error("Saved data is temporarily unavailable.", 503);
  }
}
