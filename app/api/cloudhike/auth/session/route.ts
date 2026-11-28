import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db, userCredits } from "@/db";
import { CLOUDHIKE_SESSION_COOKIE, getCloudHikeSession } from "@/lib/cloudhike-auth";

export const runtime = "nodejs";

export async function GET() {
  const cookieStore = await cookies();
  const token = cookieStore.get(CLOUDHIKE_SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ user: null, credits: 0 });

  try {
    const user = await getCloudHikeSession(token);
    if (!user) {
      const response = NextResponse.json({ user: null, credits: 0 });
      response.cookies.delete(CLOUDHIKE_SESSION_COOKIE);
      return response;
    }
    const [profile] = await db.select({ credits: userCredits.credits })
      .from(userCredits)
      .where(eq(userCredits.userId, user.id))
      .limit(1);
    return NextResponse.json({ user, credits: profile?.credits ?? 0 });
  } catch {
    return NextResponse.json({ error: "Unable to verify your session." }, { status: 503 });
  }
}
