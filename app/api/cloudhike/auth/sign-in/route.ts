import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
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
    return NextResponse.json({ error: "Enter your email and password." }, { status: 400 });
  }

  const { email, password } = input as Record<string, unknown>;
  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return NextResponse.json({ error: "Check your email and password, then try again." }, { status: 400 });
  }

  let auth: Awaited<ReturnType<typeof sendAuthRequest>>;
  try {
    auth = await sendAuthRequest("/sign-in/email", {
      email: email.trim().toLowerCase(), password,
    });
  } catch (error) {
    return NextResponse.json({ error: getAuthErrorMessage(error) }, { status: 400 });
  }

  try {
    const [profile] = await db.insert(userCredits).values({
      userId: auth.user.id,
      name: auth.user.name,
      email: auth.user.email,
      credits: 0,
    }).onConflictDoUpdate({
      target: userCredits.userId,
      set: { name: auth.user.name, email: auth.user.email, updatedAt: new Date() },
    }).returning({ credits: userCredits.credits });
    if (!profile) throw new Error("Unable to load your account.");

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
    return NextResponse.json({ error: "We couldn’t load your account. Please try again." }, { status: 503 });
  }
}
