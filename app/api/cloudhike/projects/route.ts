import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { appProjectAssets, appProjects, db } from "@/db";
import { CLOUDHIKE_SESSION_COOKIE, getCloudHikeSession } from "@/lib/cloudhike-auth";
import { createUploadUrl } from "@/lib/s3";

export const runtime = "nodejs";

const MAX_ASSET_COUNT = 8;
const MAX_ASSET_SIZE = 10 * 1024 * 1024;
const MAX_TOTAL_SIZE = 30 * 1024 * 1024;
const allowedTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/markdown": "md",
};

function projectTitleFromPrompt(prompt: string) {
  const idea = prompt.trim()
    .replace(/^(?:please\s+)?(?:i\s+(?:want|would\s+like)\s+to\s+)?(?:build|create|make|design)\s+(?:me\s+)?(?:an?\s+)?(?:app\s+(?:for|that\s+)?|mobile\s+app\s+(?:for|that\s+)?|)(?:called\s+)?/i, "")
    .split(/[,.;!?\n]|\s+(?:with|that|featuring|including)\s+/i)[0]
    .trim()
    .replace(/^(?:a|an|the)\s+/i, "");
  if (!idea) return "My App";
  const words = idea.split(/\s+/).slice(0, 6);
  const title = words.map((word) => word.length <= 3 && word === word.toLowerCase()
    ? word.toUpperCase()
    : word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  return title.slice(0, 56).trim() || "My App";
}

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
      id: project.id,
      title: project.title,
      description: project.description,
      status: project.status,
      tone: "blue",
      icon: "✦",
      updated: `Created ${new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(project.createdAt)}`,
    })) });
  } catch {
    return NextResponse.json({ error: "Unable to load your projects." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await authenticatedUser();
    if (!user) return NextResponse.json({ error: "Please sign in to create a project." }, { status: 401 });

    const input: unknown = await request.json().catch(() => null);
    if (!input || typeof input !== "object") {
      return NextResponse.json({ error: "Add a description for your app idea." }, { status: 400 });
    }
    const { prompt, assets } = input as Record<string, unknown>;
    if (typeof prompt !== "string" || !prompt.trim() || prompt.trim().length > 5000) {
      return NextResponse.json({ error: "Your idea must be between 1 and 5,000 characters." }, { status: 400 });
    }
    if (!Array.isArray(assets) || assets.length > MAX_ASSET_COUNT) {
      return NextResponse.json({ error: `Attach no more than ${MAX_ASSET_COUNT} files.` }, { status: 400 });
    }

    const files: { id: string; name: string; type: string; size: number; extension: string }[] = [];
    let totalSize = 0;
    for (const asset of assets) {
      if (!asset || typeof asset !== "object") {
        return NextResponse.json({ error: "One of the selected files is invalid." }, { status: 400 });
      }
      const { id, name, type, size } = asset as Record<string, unknown>;
      const extension = typeof type === "string" ? allowedTypes[type] : undefined;
      if (typeof id !== "string" || !/^[\w-]{1,80}$/.test(id) || typeof name !== "string" || !name.trim() || typeof type !== "string" || !extension || !Number.isInteger(size) || (size as number) <= 0 || (size as number) > MAX_ASSET_SIZE) {
        return NextResponse.json({ error: "Use JPEG, PNG, WebP, PDF, Markdown, or text files up to 10 MB each." }, { status: 415 });
      }
      totalSize += size as number;
      files.push({
        id,
        name: name.replace(/[\\/\u0000-\u001f]/g, "_").trim().slice(0, 180),
        type,
        size: size as number,
        extension,
      });
    }
    if (totalSize > MAX_TOTAL_SIZE) {
      return NextResponse.json({ error: "Selected files must total 30 MB or less." }, { status: 413 });
    }

    const title = projectTitleFromPrompt(prompt);
    const result = await db.transaction(async (tx) => {
      const [project] = await tx.insert(appProjects).values({
        userId: user.id,
        title,
        description: prompt.trim(),
        status: files.length ? "uploading" : "ready",
      }).returning();
      if (!project) throw new Error("Project could not be created.");

      if (!files.length) return { project, uploads: [] as { assetId: string; url: string; type: string }[] };

      const rows = files.map((file) => ({
        attachmentId: file.id,
        projectId: project.id,
        storageKey: `users/${user.id.replace(/[^a-zA-Z0-9_-]/g, "_")}/projects/${project.id}/${randomUUID()}.${file.extension}`,
        fileName: file.name,
        contentType: file.type,
        size: file.size,
      }));
      const inserted = await tx.insert(appProjectAssets).values(rows).returning({ storageKey: appProjectAssets.storageKey, contentType: appProjectAssets.contentType });
      const attachmentIds = new Map(rows.map((row) => [row.storageKey, row.attachmentId]));
      const uploads = await Promise.all(inserted.map(async (asset, index) => ({
        attachmentId: attachmentIds.get(asset.storageKey) ?? files[index].id,
        url: await createUploadUrl(asset.storageKey, asset.contentType),
        type: asset.contentType,
      })));
      return { project, uploads };
    });

    return NextResponse.json({
      project: { id: result.project.id, title: result.project.title, status: result.project.status },
      uploads: result.uploads,
    }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Unable to create the project. Please try again." }, { status: 503 });
  }
}
