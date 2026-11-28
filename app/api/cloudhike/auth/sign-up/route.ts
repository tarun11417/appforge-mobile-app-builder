import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, userCredits } from "@/db";
import {
  CLOUDHIKE_SESSION_COOKIE,
  getAuthErrorMessage,
  sendAuthRequest,
} from "@/lib/cloudhike-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const input: unknown = await request.json().catch(() => null);
  if (!input || typeof input !== "object") {
    return NextResponse.json({ error: "Enter your name, email, and password." }, { status: 400 });
  }

  const { name, email, password } = input as Record<string, unknown>;
  if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 80) {
    return NextResponse.json({ error: "Name must be between 2 and 80 characters." }, { status: 400 });
  }
  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return NextResponse.json({ error: "Password must be between 8 and 128 characters." }, { status: 400 });
  }

  let auth: Awaited<ReturnType<typeof sendAuthRequest>>;
  try {
    auth = await sendAuthRequest("/sign-up/email", {
      name: name.trim(), email: email.trim().toLowerCase(), password,
    });
  } catch (error) {
    return NextResponse.json({ error: getAuthErrorMessage(error) }, { status: 400 });
  }

  try {
    const [createdProfile] = await db.insert(userCredits).values({
      userId: auth.user.id,
      name: auth.user.name,
      email: auth.user.email,
      credits: 100,
    }).onConflictDoNothing().returning({ credits: userCredits.credits });
    const [profile] = createdProfile
      ? [createdProfile]
      : await db.select({ credits: userCredits.credits }).from(userCredits).where(
          eq(userCredits.userId, auth.user.id),
        ).limit(1);

    if (!profile) throw new Error("Unable to initialize the new account.");
    const response = NextResponse.json({ user: auth.user, credits: profile.credits });
    response.cookies.set(CLOUDHIKE_SESSION_COOKIE, auth.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return response;
  } catch {
    return NextResponse.json({ error: "Your account was created, but we couldn’t finish setting it up. Please try signing in." }, { status: 503 });
  }
}
