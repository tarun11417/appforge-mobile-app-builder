import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { appProjects, db } from "@/db";
import { CLOUDHIKE_SESSION_COOKIE, getCloudHikeSession } from "@/lib/cloudhike-auth";
import { streamAgentText } from "@/lib/appforge-agent";

export const runtime = "nodejs";
export const maxDuration = 300;

type Action = "plan" | "revise" | "generate";
type Turn = { role: "user" | "assistant"; text: string };

function providerFailure(error: unknown) {
  const detail = error instanceof Error ? error.message : "Unknown provider error";
  const record = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const status = typeof record.status === "number" ? record.status : undefined;
  const isHuggingFace = process.env.AI_PROVIDER === "huggingface";
  console.error("AppForge AI provider request failed:", {
    name: error instanceof Error ? error.name : "UnknownError",
    status,
    detail: detail.slice(0, 1200),
    model: process.env.AI_MODEL || (isHuggingFace ? process.env.HF_MODEL : "qwen3:4b"),
    host: isHuggingFace ? process.env.HF_HOST_URL || "(missing)" : process.env.AI_HOST_URL || "http://localhost:11434/v1",
  });
  if (detail.startsWith("Hugging Face is not configured")) return detail;
  if (!isHuggingFace && record.name === "APIConnectionError") return "Ollama is not running at localhost:11434. Install and start Ollama, then download the qwen3:4b model.";
  if (status === 401 || status === 403) return "Hugging Face rejected HF_TOKEN. Check that it is valid and has permission to use Inference Providers.";
  if (status === 402) return "Hugging Face needs prepaid Inference Providers credits or a PRO subscription before this model can run. Add credits in your Hugging Face account, then retry.";
  if (status === 404 && !isHuggingFace) return "Ollama is responding, but the configured local model is missing. Run `ollama pull qwen3:4b`, then retry.";
  if (status === 404) return "Hugging Face could not find this model or an inference provider. Check HF_MODEL and the model’s provider availability.";
  if (status === 429) return "Hugging Face rate limit reached. Wait a moment, then try again.";
  if (status && status >= 500) return `Hugging Face’s inference service returned an error (${status}). Try again shortly.`;
  if (record.name === "APIConnectionError") return "Could not connect to Hugging Face. Check HF_HOST_URL and your server’s network access.";
  return "The AI provider request failed. Check the server logs for the Hugging Face response details.";
}

function parseScreenTitles(plan: string) {
  const screens: string[] = [];
  const expression = /^\s*\d+[.)]\s+\*{0,2}([^*—:]+?)\*{0,2}\s*(?:—|–|-|:)\s+.+$/gm;
  for (const match of plan.matchAll(expression)) {
    const title = match[1].trim().replace(/\*+$/g, "");
    if (title && !screens.includes(title)) screens.push(title);
  }
  return screens.slice(0, 10);
}

function cleanTurns(value: unknown): Turn[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-20).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const turn = item as Record<string, unknown>;
    if ((turn.role !== "user" && turn.role !== "assistant") || typeof turn.text !== "string") return [];
    return [{ role: turn.role, text: turn.text.slice(0, 4000) }];
  });
}

function sseResponse(project: { title: string; description: string }, action: Action, body: Record<string, unknown>) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (data: Record<string, unknown>) => {
        if (controller.desiredSize !== null) controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      };
      const history = cleanTurns(body.history);
      const historyText = history.map((turn) => `${turn.role === "user" ? "User" : "Assistant"}: ${turn.text}`).join("\n\n");
      try {
        if (action === "plan" || action === "revise") {
          send({ type: "status", text: action === "plan" ? "Reading your brief and mapping the app’s main journeys…" : "Applying your feedback to the app plan…" });
          send({ type: "status", text: "Organizing the screens, navigation, and visual direction…" });
          const input = action === "plan"
            ? `Create an initial mobile app plan from this user brief. Analyze the intended audience and goals, then propose the most useful screens, navigation, key interactions, visual direction, and any necessary assumptions. Make the numbered Screens list follow the exact format in your instructions.\n\nPROJECT NAME: ${project.title}\nUSER BRIEF:\n${project.description}`
            : `Revise the existing app plan using the latest user feedback. Return the complete updated plan, not just a list of changes. Keep all unaffected requirements. Use the exact numbered Screens format in your instructions.\n\nPROJECT NAME: ${project.title}\nORIGINAL USER BRIEF:\n${project.description}\n\nCONVERSATION:\n${historyText}`;
          send({ type: "status", text: "Writing your detailed screen-by-screen plan…" });
          const plan = await streamAgentText(input, (delta) => send({ type: "delta", delta }));
          send({ type: "done", plan, screens: parseScreenTitles(plan), awaitingConfirmation: true });
        } else {
          const approvedPlan = typeof body.plan === "string" ? body.plan.slice(0, 18000) : "";
          const titles = Array.isArray(body.screens)
            ? body.screens.filter((item): item is string => typeof item === "string").slice(0, 10).map((title) => title.trim().slice(0, 80)).filter(Boolean)
            : [];
          if (!approvedPlan || !titles.length) {
            send({ type: "error", message: "Create a plan with at least one screen before generating." });
            return;
          }
          for (const [index, title] of titles.entries()) {
            send({ type: "screen_start", title, index, total: titles.length });
            send({ type: "status", text: `Designing screen ${index + 1} of ${titles.length}: ${title}…` });
            const input = `Generate the approved screen specification for exactly one screen. Work only on the current screen and follow the required headings in your instructions.\n\nPROJECT NAME: ${project.title}\nORIGINAL USER BRIEF:\n${project.description}\n\nAPPROVED PLAN:\n${approvedPlan}\n\nCURRENT SCREEN (${index + 1} of ${titles.length}): ${title}\n\nUse the plan and project context to make this screen specific and consistent. Do not output source code.`;
            await streamAgentText(input, (delta) => send({ type: "screen_delta", title, delta }));
            send({ type: "screen_done", title, index, total: titles.length });
          }
          send({ type: "done", generated: titles.length });
        }
      } catch (error) {
        send({ type: "error", message: providerFailure(error) });
      } finally {
        if (controller.desiredSize !== null) controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  try {
    const projectId = Number((await params).projectId);
    if (!Number.isSafeInteger(projectId) || projectId <= 0) return NextResponse.json({ error: "Invalid project." }, { status: 400 });
    const token = (await cookies()).get(CLOUDHIKE_SESSION_COOKIE)?.value;
    const user = token ? await getCloudHikeSession(token) : null;
    if (!user) return NextResponse.json({ error: "Sign in to use the AI agent." }, { status: 401 });
    const [project] = await db.select({ title: appProjects.title, description: appProjects.description })
      .from(appProjects).where(and(eq(appProjects.id, projectId), eq(appProjects.userId, user.id))).limit(1);
    if (!project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid agent request." }, { status: 400 });
    const input = body as Record<string, unknown>;
    const action = input.action;
    if (action !== "plan" && action !== "revise" && action !== "generate") {
      return NextResponse.json({ error: "Unknown agent action." }, { status: 400 });
    }
    if (action === "revise" && !cleanTurns(input.history).some((turn) => turn.role === "user")) {
      return NextResponse.json({ error: "Add your requested plan change first." }, { status: 400 });
    }
    return sseResponse(project, action, input);
  } catch (error) {
    console.error("Unable to start AppForge agent:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Unable to start the AI agent for this project." }, { status: 500 });
  }
}
