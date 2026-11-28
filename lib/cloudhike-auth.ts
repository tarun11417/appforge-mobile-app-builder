import "server-only";

export const CLOUDHIKE_SESSION_COOKIE = "appforge_session";

export type CloudHikeUser = {
  id: string;
  name: string;
  email: string;
};

type CloudHikeAuthResult = {
  token: string;
  user: CloudHikeUser;
};

function authConfig() {
  const url = process.env.AUTH_URL?.replace(/\/+$/, "");
  const key = process.env.AUTH_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("CloudHike Auth is not configured.");
  return { url, key };
}

function normalizeUser(value: unknown): CloudHikeUser | null {
  if (!value || typeof value !== "object") return null;
  const user = value as Record<string, unknown>;
  const id = user.id ?? user.userId;
  const email = user.email;
  if (typeof id !== "string" || typeof email !== "string") return null;
  return {
    id,
    email,
    name: typeof user.name === "string" && user.name.trim()
      ? user.name.trim()
      : email.split("@")[0],
  };
}

async function readResponse(response: Response): Promise<Record<string, unknown>> {
  const value: unknown = await response.json().catch(() => ({}));
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

export async function sendAuthRequest(
  path: "/sign-up/email" | "/sign-in/email",
  body: Record<string, string>,
): Promise<CloudHikeAuthResult> {
  const { url, key } = authConfig();
  const response = await fetch(`${url}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const data = await readResponse(response);
  if (!response.ok) {
    const message = typeof data.message === "string" ? data.message : "Authentication failed. Please check your details and try again.";
    throw new Error(message.slice(0, 240));
  }

  const token = data.token;
  const user = normalizeUser(data.user);
  if (typeof token !== "string" || !token || !user) {
    throw new Error("CloudHike returned an invalid authentication response.");
  }
  return { token, user };
}

export async function getCloudHikeSession(token: string): Promise<CloudHikeUser | null> {
  const { url, key } = authConfig();
  const response = await fetch(`${url}/get-session`, {
    headers: { "x-api-key": key, authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error("Unable to verify the current session.");
  const data = await readResponse(response);
  if (data.user === null || data.session === null) return null;
  return normalizeUser(data.user ?? data);
}

export async function signOutFromCloudHike(token: string): Promise<void> {
  const { url, key } = authConfig();
  const response = await fetch(`${url}/sign-out`, {
    method: "POST",
    headers: { "x-api-key": key, authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("Unable to sign out from CloudHike.");
}

export function getAuthErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message.slice(0, 240)
    : "Authentication is temporarily unavailable. Please try again.";
}
