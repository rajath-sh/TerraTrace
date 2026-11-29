import { institutionMode, workspaceHeader } from "./workspace-mode";

const versions = new Map<string, string | null>();
const pendingWrites = new Map<string, Promise<void>>();

async function requireSuccess(response: Response) {
  if (response.ok) return;
  const detail = await response.json().catch(() => null) as { error?: unknown } | null;
  throw new Error(typeof detail?.error === "string" ? detail.error : "Cloud storage is temporarily unavailable.");
}

function recordUrl(key: string) {
  return "/api/workspace?key=" + encodeURIComponent(key);
}

export async function readCloudRecord(key: string): Promise<unknown> {
  await pendingWrites.get(key)?.catch(() => undefined);
  const response = await fetch(recordUrl(key), {
    cache: "no-store", headers: { [workspaceHeader]: institutionMode },
  });
  await requireSuccess(response);
  if (response.status === 204) {
    versions.set(key, null);
    return null;
  }
  const { url, etag } = await response.json() as { url?: string; etag?: string };
  if (!url || !etag) throw new Error("Cloud storage did not return a record version.");
  const saved = await fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
  await requireSuccess(saved);
  if (saved.headers.get("ETag") !== etag) throw new Error("This record changed. Reload before saving.");
  const value = await saved.json();
  versions.set(key, etag);
  return value;
}

export async function writeCloudRecord(key: string, value: unknown): Promise<void> {
  const previous = pendingWrites.get(key);
  const body = new Blob([JSON.stringify(value)], { type: "application/json" });
  const write = (async () => {
    await previous;
    if (!versions.has(key)) throw new Error("Reload the saved record before making changes.");
    const version = versions.get(key);
    const condition: Record<string, string> = version ? { "If-Match": version } : { "If-None-Match": "*" };
    const response = await fetch(recordUrl(key) + "&size=" + body.size, {
      method: "PUT", headers: { ...condition, [workspaceHeader]: institutionMode },
    });
    await requireSuccess(response);
    const { url } = await response.json() as { url?: string };
    if (!url) throw new Error("Cloud storage did not return an upload URL.");
    const uploadHeaders = new Headers(condition);
    uploadHeaders.set("Content-Type", body.type);
    const saved = await fetch(url, {
      method: "PUT", credentials: "omit", referrerPolicy: "no-referrer", headers: uploadHeaders, body,
    });
    if (saved.status === 409 || saved.status === 412) {
      throw new Error("This record changed in another session. Reload before saving.");
    }
    await requireSuccess(saved);
    const savedVersion = saved.headers.get("ETag");
    if (!savedVersion) throw new Error("Reload the saved record before making changes.");
    versions.set(key, savedVersion);
  })();
  pendingWrites.set(key, write);
  try { await write; }
  finally { if (pendingWrites.get(key) === write) pendingWrites.delete(key); }
}
