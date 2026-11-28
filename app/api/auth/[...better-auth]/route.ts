import { NextResponse } from "next/server";

function retiredAuthEndpoint() {
  return NextResponse.json(
    { error: "This authentication endpoint has been retired. Use the AppForge CloudHike sign-in flow." },
    { status: 410 },
  );
}

export const GET = retiredAuthEndpoint;
export const POST = retiredAuthEndpoint;
