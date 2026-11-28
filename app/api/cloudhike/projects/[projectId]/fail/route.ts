import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { appProjectAssets, appProjects, db } from "@/db";
import { CLOUDHIKE_SESSION_COOKIE, getCloudHikeSession } from "@/lib/cloudhike-auth";
import { deleteStoredObject } from "@/lib/s3";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const projectId = Number((await params).projectId);
  if (!Number.isSafeInteger(projectId) || projectId <= 0) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  try {
    const token = (await cookies()).get(CLOUDHIKE_SESSION_COOKIE)?.value;
    const user = token ? await getCloudHikeSession(token) : null;
    if (!user) return NextResponse.json({ error: "Please sign in to update this project." }, { status: 401 });
    const [project] = await db.select({ id: appProjects.id })
      .from(appProjects)
      .where(and(eq(appProjects.id, projectId), eq(appProjects.userId, user.id)))
      .limit(1);
    if (!project) return NextResponse.json({ error: "Project not found." }, { status: 404 });

    const assets = await db.select({ storageKey: appProjectAssets.storageKey })
      .from(appProjectAssets).where(eq(appProjectAssets.projectId, projectId));
    await Promise.allSettled(assets.map((asset) => deleteStoredObject(asset.storageKey)));
    await db.update(appProjects).set({ status: "failed", updatedAt: new Date() })
      .where(and(eq(appProjects.id, projectId), eq(appProjects.userId, user.id)));
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Unable to update the project status." }, { status: 503 });
  }
}
