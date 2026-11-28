import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, userCredits } from "@/db";
import {
  CLOUDHIKE_SESSION_COOKIE,
  getCloudHikeSession,
} from "@/lib/cloudhike-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  let expectedOrigin: string;
  try {
    expectedOrigin = configuredAppUrl
      ? new URL(configuredAppUrl).origin
      : new URL(request.url).origin;
  } catch {
    return NextResponse.json({ error: "Social sign-in is not configured." }, { status: 503 });
  }
  if (!origin || origin !== expectedOrigin) {
    return NextResponse.json({ error: "Invalid callback origin." }, { status: 403 });
  }

  const input: unknown = await request.json().catch(() => null);
  const token = input && typeof input === "object" && "token" in input
    ? (input as { token?: unknown }).token
    : null;
  if (typeof token !== "string" || !token || token.length > 8192) {
    return NextResponse.json({ error: "The sign-in response was invalid. Please try again." }, { status: 400 });
  }

  try {
    const user = await getCloudHikeSession(token);
    if (!user) return NextResponse.json({ error: "Your sign-in could not be verified." }, { status: 401 });

    const [createdProfile] = await db.insert(userCredits).values({
      userId: user.id,
      name: user.name,
      email: user.email,
      credits: 100,
    }).onConflictDoNothing().returning({ credits: userCredits.credits });
    const [profile] = createdProfile
      ? [createdProfile]
      : await db.select({ credits: userCredits.credits }).from(userCredits)
          .where(eq(userCredits.userId, user.id)).limit(1);
    if (!profile) throw new Error("Account profile unavailable.");

    const response = NextResponse.json({ user, credits: profile.credits });
    response.cookies.set(CLOUDHIKE_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return response;
  } catch {
    return NextResponse.json({ error: "Unable to complete sign-in. Please try again." }, { status: 503 });
  }
}
