import { desc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db, appProjects } from "@/db";
import { CLOUDHIKE_SESSION_COOKIE, getCloudHikeSession } from "@/lib/cloudhike-auth";

export const runtime = "nodejs";

async function authenticatedUser() {
  const token = (await cookies()).get(CLOUDHIKE_SESSION_COOKIE)?.value;
  return token ? getCloudHikeSession(token) : null;
}

export async function GET() {
  try {
    const user = await authenticatedUser();
    if (!user) return NextResponse.json({ error: "Sign in to view your projects." }, { status: 401 });

    const rows = await db.select().from(appProjects)
      .where(eq(appProjects.userId, user.id))
      .orderBy(desc(appProjects.createdAt));
    return NextResponse.json({ projects: rows.map((project) => ({
      title: project.title,
      description: project.description,
      tone: "blue",
      icon: "✦",
      updated: `Created ${new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(project.createdAt)}`,
    })) });
  } catch {
    return NextResponse.json({ error: "Unable to load your projects." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const input: unknown = await request.json().catch(() => null);
  if (!input || typeof input !== "object") {
    return NextResponse.json({ error: "Add a description for your app idea." }, { status: 400 });
  }
  const { title, description } = input as Record<string, unknown>;
  if (typeof title !== "string" || !title.trim() || title.length > 80 || typeof description !== "string" || !description.trim() || description.length > 5000) {
    return NextResponse.json({ error: "Your idea must have a title and a description under 5,000 characters." }, { status: 400 });
  }

  try {
    const user = await authenticatedUser();
    if (!user) return NextResponse.json({ error: "Your session expired. Please sign in again." }, { status: 401 });
    const [project] = await db.insert(appProjects).values({
      userId: user.id,
      title: title.trim(),
      description: description.trim(),
    }).returning();
    if (!project) throw new Error("Project insert did not return a row.");
    return NextResponse.json({ project: {
      title: project.title,
      description: project.description,
      tone: "blue",
      icon: "✦",
      updated: "Created just now",
    } }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Unable to save your project. Please try again." }, { status: 503 });
  }
}
