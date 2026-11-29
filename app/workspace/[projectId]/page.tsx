import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { appProjects, db } from "@/db";
import { CLOUDHIKE_SESSION_COOKIE, getCloudHikeSession } from "@/lib/cloudhike-auth";
import Workspace from "./workspace";

export const runtime = "nodejs";

export default async function ProjectWorkspace({ params }: { params: Promise<{ projectId: string }> }) {
  const projectId = Number((await params).projectId);
  if (!Number.isSafeInteger(projectId) || projectId <= 0) notFound();
  const token = (await cookies()).get(CLOUDHIKE_SESSION_COOKIE)?.value;
  let user;
  try { user = token ? await getCloudHikeSession(token) : null; } catch { redirect("/"); }
  if (!user) redirect("/");
  const [project] = await db.select().from(appProjects).where(and(
    eq(appProjects.id, projectId), eq(appProjects.userId, user.id),
  )).limit(1);
  if (!project) notFound();
  return <Workspace projectId={project.id} title={project.title} prompt={project.description} />;
}
