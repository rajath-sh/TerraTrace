import { CognitoJwtVerifier } from "aws-jwt-verify";

export const sessionCookie = "__Host-terratrace";
export const loginCookie = "__Host-terratrace-login";
export const secureCookie = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

let verifier: ReturnType<typeof CognitoJwtVerifier.create> | undefined;
export async function readIdentity(token?: string, nonce?: string) {
  const userPoolId = process.env.TERRATRACE_USER_POOL;
  const clientId = process.env.TERRATRACE_CLIENT_ID;
  if (!token || !userPoolId || !clientId) return null;
  try {
    verifier ??= CognitoJwtVerifier.create({ userPoolId, clientId, tokenUse: "id" });
    const claims = await verifier.verify(token);
    return nonce && claims.nonce !== nonce ? null : identityFromClaims(claims);
  } catch {
    return null;
  }
}

export function identityFromClaims(claims: { sub: string; "cognito:groups"?: string[] }) {
  const tenants = (claims["cognito:groups"] ?? []).filter(group => /^tenant-[a-z0-9][a-z0-9-]{0,47}$/.test(group));
  if (tenants.length !== 1 || !/^[a-f0-9-]{36}$/i.test(claims.sub)) return null;
  return { tenant: tenants[0], user: claims.sub };
}
