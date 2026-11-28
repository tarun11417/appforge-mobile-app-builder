import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { appProjectAssets, appProjects, db } from "@/db";
import { CLOUDHIKE_SESSION_COOKIE, getCloudHikeSession } from "@/lib/cloudhike-auth";
import { deleteStoredObject, getStoredObjectInfo } from "@/lib/s3";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId: value } = await params;
  const projectId = Number(value);
  if (!Number.isSafeInteger(projectId) || projectId <= 0) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  try {
    const token = (await cookies()).get(CLOUDHIKE_SESSION_COOKIE)?.value;
    const user = token ? await getCloudHikeSession(token) : null;
    if (!user) return NextResponse.json({ error: "Please sign in to finish creating this project." }, { status: 401 });

    const [project] = await db.select().from(appProjects).where(and(
      eq(appProjects.id, projectId), eq(appProjects.userId, user.id),
    )).limit(1);
    if (!project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
    if (project.status === "ready") return NextResponse.json({ project: { id: project.id, status: project.status } });
    if (project.status !== "uploading") return NextResponse.json({ error: "This project can’t be completed." }, { status: 409 });

    const assets = await db.select().from(appProjectAssets).where(eq(appProjectAssets.projectId, projectId));
    if (!assets.length) return NextResponse.json({ error: "No reference assets were found." }, { status: 400 });

    const checks = await Promise.all(assets.map(async (asset) => {
      try {
        const object = await getStoredObjectInfo(asset.storageKey);
        return object.ContentLength === asset.size && object.ContentLength <= 10 * 1024 * 1024 && object.ContentType === asset.contentType;
      } catch {
        return false;
      }
    }));
    if (checks.some((isValid) => !isValid)) {
      await Promise.allSettled(assets.map((asset) => deleteStoredObject(asset.storageKey)));
      await db.update(appProjects).set({ status: "failed", updatedAt: new Date() })
        .where(and(eq(appProjects.id, projectId), eq(appProjects.userId, user.id)));
      return NextResponse.json({ error: "One or more uploads did not finish correctly. Please start the project again." }, { status: 422 });
    }

    const [ready] = await db.update(appProjects).set({ status: "ready", updatedAt: new Date() })
      .where(and(eq(appProjects.id, projectId), eq(appProjects.userId, user.id)))
      .returning({ id: appProjects.id, status: appProjects.status });
    if (!ready) return NextResponse.json({ error: "Unable to finish this project." }, { status: 503 });
    return NextResponse.json({ project: ready });
  } catch {
    return NextResponse.json({ error: "Unable to finish uploading assets." }, { status: 503 });
  }
}
