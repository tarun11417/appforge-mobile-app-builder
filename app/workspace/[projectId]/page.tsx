import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, FileText, ImageIcon, Sparkles } from "lucide-react";
import { appProjectAssets, appProjects, db } from "@/db";
import { CLOUDHIKE_SESSION_COOKIE, getCloudHikeSession } from "@/lib/cloudhike-auth";
import { createDownloadUrl } from "@/lib/s3";

export const runtime = "nodejs";

export default async function ProjectWorkspace({ params }: { params: Promise<{ projectId: string }> }) {
  const projectId = Number((await params).projectId);
  if (!Number.isSafeInteger(projectId) || projectId <= 0) notFound();

  const token = (await cookies()).get(CLOUDHIKE_SESSION_COOKIE)?.value;
  let user;
  try {
    user = token ? await getCloudHikeSession(token) : null;
  } catch {
    redirect("/");
  }
  if (!user) redirect("/");

  const [project] = await db.select().from(appProjects).where(and(
    eq(appProjects.id, projectId), eq(appProjects.userId, user.id),
  )).limit(1);
  if (!project) notFound();

  const assets = await db.select().from(appProjectAssets)
    .where(eq(appProjectAssets.projectId, projectId));
  const signedAssets = await Promise.all(assets.map(async (asset) => ({
    ...asset,
    url: await createDownloadUrl(asset.storageKey),
  })));

  return (
    <main className="min-h-screen bg-[#fafafd] px-5 py-8 text-[#292a30] sm:px-8">
      <div className="mx-auto max-w-5xl">
        <a href="/" className="inline-flex items-center gap-2 text-xs font-semibold text-[#777985] transition hover:text-[#635bdf]"><ArrowLeft size={15} /> Back to AppForge</a>
        <header className="mt-8 flex flex-wrap items-start justify-between gap-4 border-b border-[#ecebf1] pb-6">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d9eee1] bg-[#f3faf5] px-2.5 py-1 text-[10px] font-semibold text-[#43835d]"><CheckCircle2 size={12} /> Project created</span>
            <h1 className="mt-3 text-3xl font-bold tracking-[-1px] sm:text-4xl">{project.title}</h1>
            <p className="mt-2 text-xs text-[#858691]">Created {new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(project.createdAt)}</p>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#e6e4fa] bg-white px-3 py-2 text-[11px] font-semibold text-[#665ddd]"><Sparkles size={14} /> Ready for the next step</div>
        </header>

        <section className="mt-8 grid gap-5 md:grid-cols-[1.4fr_.9fr]">
          <article className="rounded-2xl border border-[#ecebf1] bg-white p-5 shadow-[0_5px_18px_rgba(32,28,66,.03)] sm:p-7">
            <div className="text-[10px] font-bold uppercase tracking-[1.3px] text-[#8179d9]">Your app idea</div>
            <h2 className="mt-2 text-lg font-bold">Project brief</h2>
            <p className="mt-4 whitespace-pre-wrap text-sm leading-7 text-[#666772]">{project.description}</p>
          </article>
          <aside className="rounded-2xl border border-[#ecebf1] bg-white p-5 shadow-[0_5px_18px_rgba(32,28,66,.03)] sm:p-6">
            <div className="text-[10px] font-bold uppercase tracking-[1.3px] text-[#8179d9]">Reference files</div>
            <h2 className="mt-2 text-lg font-bold">Assets <span className="text-sm font-medium text-[#9999a2]">({signedAssets.length})</span></h2>
            {signedAssets.length ? <ul className="mt-4 space-y-2">
              {signedAssets.map((asset) => <li key={asset.id}>
                <a href={asset.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-3 rounded-xl border border-[#efeff3] p-3 transition hover:border-[#d8d4fa] hover:bg-[#fcfbff]">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#f2f0ff] text-[#7067df]">{asset.contentType.startsWith("image/") ? <ImageIcon size={17} /> : <FileText size={17} />}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-[#42434b]">{asset.fileName}</span><span className="mt-1 block text-[10px] text-[#92929b]">{(asset.size / 1024).toFixed(0)} KB · {asset.contentType}</span></span>
                </a>
              </li>)}
            </ul> : <p className="mt-3 text-xs leading-5 text-[#858691]">No reference assets were attached to this project.</p>}
          </aside>
        </section>

        <div className="mt-6 rounded-xl border border-[#e8e6fa] bg-[#f7f6ff] p-4 text-xs leading-5 text-[#716c9a]">
          <span className="font-semibold text-[#5e58b7]">Your project is saved.</span> The AI build workflow will be available here when it’s connected.
        </div>
      </div>
    </main>
  );
}
