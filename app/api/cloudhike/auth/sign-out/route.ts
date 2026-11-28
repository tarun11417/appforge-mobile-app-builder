import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  CLOUDHIKE_SESSION_COOKIE,
  signOutFromCloudHike,
} from "@/lib/cloudhike-auth";

export const runtime = "nodejs";

export async function POST() {
  const cookieStore = await cookies();
  const token = cookieStore.get(CLOUDHIKE_SESSION_COOKIE)?.value;
  if (token) {
    try {
      await signOutFromCloudHike(token);
    } catch {
      // Clear the local session even if CloudHike cannot be reached.
    }
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(CLOUDHIKE_SESSION_COOKIE);
  return response;
}
