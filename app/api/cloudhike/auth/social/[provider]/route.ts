import { NextResponse } from "next/server";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ provider: string }> },
) {
  const { provider } = await params;
  if (provider !== "google" && provider !== "github") {
    return NextResponse.json({ error: "Unsupported sign-in provider." }, { status: 404 });
  }

  const authUrl = process.env.AUTH_URL?.replace(/\/+$/, "");
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!authUrl || !appUrl) {
    return NextResponse.json({ error: "CloudHike social sign-in is not configured." }, { status: 503 });
  }

  let callbackUrl: string;
  try {
    const appOrigin = new URL(appUrl);
    if (appOrigin.protocol !== "https:" && appOrigin.hostname !== "localhost") {
      return NextResponse.json({ error: "The app URL must use HTTPS." }, { status: 500 });
    }
    callbackUrl = new URL("/auth/callback", appOrigin).toString();
  } catch {
    return NextResponse.json({ error: "The app URL is invalid." }, { status: 500 });
  }

  const destination = `${authUrl}/social/${provider}?to=${encodeURIComponent(callbackUrl)}`;
  return NextResponse.redirect(destination);
}
