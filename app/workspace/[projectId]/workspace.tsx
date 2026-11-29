"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowDownToLine, ArrowLeft, ArrowUp, Check, ChevronDown, ChevronRight,
  Code2, Ellipsis, Eye, FileCode2, FileJson2, FileText, Folder,
  FolderOpen, Grip, Layers3, Link2, Maximize2, MoreHorizontal,
  Plus, QrCode, Smartphone, Sparkles, WandSparkles, X,
} from "lucide-react";

type ChatMessage = { role: "user" | "assistant"; text: string; status?: string };
type AgentAction = "plan" | "revise" | "generate";

export default function Workspace({ projectId, title, prompt }: { projectId: number; title: string; prompt: string }) {
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [screens, setScreens] = useState<string[]>([]);
  const [screenSpecs, setScreenSpecs] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState("");
  const [planScreens, setPlanScreens] = useState<string[]>([]);
  const [workflow, setWorkflow] = useState<"planning" | "review" | "generating" | "ready" | "error">("planning");
  const [busy, setBusy] = useState(false);
  const [agentStatus, setAgentStatus] = useState("Starting your app plan…");
  const [dragged, setDragged] = useState<number | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [selectedScreen, setSelectedScreen] = useState("");
  const [expanded, setExpanded] = useState(true);
  const autoStarted = useRef(false);
  const shortPrompt = prompt.length > 78 ? `${prompt.slice(0, 78).trimEnd()}…` : prompt;

  async function consumeAgentStream(response: Response, onEvent: (event: Record<string, unknown>) => void) {
    if (!response.ok || !response.body) {
      const error = await response.json().catch(() => null) as { error?: string } | null;
      throw new Error(error?.error || "The AI agent could not start.");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    function processFrames() {
      const frames = buffer.split("\n\n");
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        const data = frame.split("\n").find((line) => line.startsWith("data: "))?.slice(6);
        if (!data) continue;
        try { onEvent(JSON.parse(data) as Record<string, unknown>); } catch { /* Ignore malformed server events. */ }
      }
    }
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      processFrames();
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const data = buffer.split("\n").find((line) => line.startsWith("data: "))?.slice(6);
      if (data) try { onEvent(JSON.parse(data) as Record<string, unknown>); } catch { /* Ignore malformed server events. */ }
    }
  }

  async function startAgent(action: AgentAction, turns: ChatMessage[] = messages) {
    const assistantIndex = turns.length;
    if (action !== "plan") {
      setMessages((current) => [...current, { role: "assistant", text: "" }]);
    }
    setBusy(true);
    setAgentStatus(action === "plan" ? "Reading your brief and mapping the app’s main journeys…" : action === "revise" ? "Updating the plan with your feedback…" : "Getting ready to generate your screens…");
    setWorkflow(action === "generate" ? "generating" : "planning");
    try {
      const response = await fetch(`/api/cloudhike/projects/${projectId}/agent`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, history: turns, plan, screens: planScreens }),
      });
      await consumeAgentStream(response, (event) => {
        if (event.type === "status" && typeof event.text === "string") {
          setAgentStatus(event.text);
          setMessages((current) => current.map((item, index) => index === assistantIndex && item.role === "assistant" ? { ...item, status: event.text as string } : item));
        } else if (event.type === "delta" && typeof event.delta === "string") {
            const delta = event.delta;
            setMessages((current) => current.map((item, index) => index === assistantIndex && item.role === "assistant" ? { ...item, text: item.text + delta } : item));
        } else if (event.type === "screen_start" && typeof event.title === "string") {
          const screenTitle = event.title;
          setScreens((current) => current.includes(screenTitle) ? current : [...current, screenTitle]);
          setSelectedScreen(screenTitle);
          setScreenSpecs((current) => ({ ...current, [screenTitle]: "" }));
        } else if (event.type === "screen_delta" && typeof event.title === "string" && typeof event.delta === "string") {
          const screenTitle = event.title;
          const delta = event.delta;
          setScreenSpecs((current) => ({ ...current, [screenTitle]: (current[screenTitle] || "") + delta }));
        } else if (event.type === "done" && typeof event.plan === "string") {
          setPlan(event.plan);
          const parsed = Array.isArray(event.screens) ? event.screens.filter((item): item is string => typeof item === "string") : [];
          setPlanScreens(parsed);
          setWorkflow("review");
          setAgentStatus(parsed.length ? "Plan ready · review it below, then confirm to generate screens." : "Plan ready, but its screen list needs clarification. Ask me to revise the plan.");
          setBusy(false);
        } else if (event.type === "done" && typeof event.generated === "number") {
          setWorkflow("ready");
          setAgentStatus(`Finished generating ${event.generated} screens.`);
          setMessages((current) => current.map((item, index) => index === assistantIndex && item.role === "assistant" ? { ...item, status: "All screens are ready." } : item));
          setBusy(false);
        } else if (event.type === "error") {
          const errorText = typeof event.message === "string" ? event.message : "The AI agent encountered an error.";
          setWorkflow("error");
          setAgentStatus(errorText);
          setMessages((current) => current.map((item, index) => index === assistantIndex && item.role === "assistant" ? { ...item, text: item.text || errorText, status: "Needs attention" } : item));
          setBusy(false);
        }
      });
    } catch (error) {
      const errorText = error instanceof Error ? error.message : "The AI agent encountered an error.";
      setWorkflow("error");
      setAgentStatus(errorText);
      setMessages((current) => {
        const existing = current[assistantIndex];
        if (existing?.role === "assistant") return current.map((item, index) => index === assistantIndex ? { ...item, text: item.text || errorText, status: "Needs attention" } : item);
        return [...current, { role: "assistant", text: errorText, status: "Needs attention" }];
      });
      setBusy(false);
    }
  }

  const startAgentRef = useRef(startAgent);
  startAgentRef.current = startAgent;

  useEffect(() => {
    if (autoStarted.current) return;
    autoStarted.current = true;
    setMessages([{ role: "assistant", text: "", status: "Starting your app plan…" }]);
    void startAgentRef.current("plan", []);
  }, [projectId]);

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = message.trim();
    if (!value || busy || workflow === "generating") return;
    const turns = [...messages, { role: "user" as const, text: value }];
    setMessages(turns);
    setMessage("");
    if (workflow === "review" || workflow === "ready" || workflow === "error") void startAgent("revise", turns);
    else void startAgent("plan", turns);
  }

  function dropScreen(target: number) {
    if (dragged === null || dragged === target) return;
    setScreens((current) => {
      const next = [...current];
      const [item] = next.splice(dragged, 1);
      next.splice(target, 0, item);
      return next;
    });
    setDragged(null);
  }

  return (
    <main className="workspace-shell">
      <header className="workspace-header">
        <div className="workspace-brand-side">
          <a href="/" className="workspace-brand" aria-label="AppForge home"><span className="workspace-brand-mark"><Layers3 size={17} /></span><span>AppForge</span></a>
          <span className="workspace-header-divider" />
          <a className="workspace-back" href="/"><ArrowLeft size={14} /><span>Projects</span></a>
        </div>
        <div className="workspace-project-name"><span>{title}</span><button aria-label="Project options"><ChevronDown size={14} /></button><small><i /> Saved</small></div>
        <div className="workspace-header-actions">
          <button className="workspace-icon-button" title="Copy project link"><Link2 size={15} /></button>
          <button className="workspace-secondary-button" onClick={() => setQrOpen(true)}><QrCode size={15} /><span>Expo QR</span></button>
          <button className="workspace-secondary-button" title="Export project"><ArrowDownToLine size={15} /><span>Export</span></button>
          <button className="workspace-share-button"><span>Share</span><ChevronDown size={13} /></button>
          <button className="workspace-mobile-menu" aria-label="More options"><MoreHorizontal size={18} /></button>
        </div>
      </header>

      <div className="workspace-body">
        <aside className="chat-panel">
          <div className="panel-heading chat-heading"><div><span className="panel-eyebrow">YOUR BUILD</span><h1>AI Chat <span className="online-dot" /></h1></div><button className="workspace-icon-button" aria-label="Chat options"><Ellipsis size={17} /></button></div>
          <div className="prompt-context"><div className="context-icon"><Sparkles size={14} /></div><div><span>PROJECT BRIEF</span><p>{shortPrompt}</p></div></div>
          <div className="chat-thread">
            <div className="chat-date"><span /> TODAY <span /></div>
            {messages.map((item, index) => <div className={`chat-message ${item.role === "user" ? "chat-user" : "chat-assistant"}`} key={`${item.role}-${index}`}>
              {item.role === "assistant" && <div className="assistant-avatar"><Sparkles size={13} /></div>}
              <div className="chat-bubble">{item.text && <p className="agent-response-text">{item.text}</p>}{item.status && <div className="chat-progress-status"><span className={busy && index === messages.length - 1 ? "chat-status-spinner" : "chat-status-dot"} />{item.status}</div>}{item.role === "assistant" && index === messages.length - 1 && workflow === "review" && planScreens.length > 0 && <div className="plan-actions"><button onClick={() => void startAgent("generate", messages)} disabled={busy}><Check size={13} /> Confirm plan &amp; generate screens</button><span>{planScreens.length} screens · You can still request changes below</span></div>}</div>
            </div>)}
          </div>
          <div className="chat-composer-wrap"><div className="composer-hint"><WandSparkles size={12} /> {workflow === "review" ? "Ask for a plan change, or confirm below" : "Describe a change or ask a question"}</div><form className="chat-composer" onSubmit={sendMessage}><textarea aria-label="Message the AI agent" placeholder={workflow === "review" ? "What would you like to change in the plan?" : "Tell AppForge what to build…"} rows={2} value={message} disabled={busy} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} /><div className="composer-actions"><button type="button" className="workspace-icon-button" aria-label="Add attachment"><Plus size={17} /></button><span>{busy ? "Agent is working…" : "↵ to send"}</span><button className="composer-send" type="submit" disabled={!message.trim() || busy} aria-label="Send message"><ArrowUp size={17} /></button></div></form><p className="chat-disclaimer">{agentStatus}</p></div>
        </aside>

        <section className="canvas-panel" aria-label="App canvas">
          <div className="canvas-toolbar"><div className="canvas-title"><span className="canvas-status" /><span>Canvas</span><span className="canvas-divider" /><span className="canvas-count">{screens.length} screens</span></div><div className="canvas-tools"><button title="Add screen"><Plus size={15} /><span>Add screen</span></button><span className="canvas-divider" /><button title="Zoom out">−</button><span className="zoom-level">100%</span><button title="Zoom in">+</button><button title="Fit canvas"><Maximize2 size={14} /></button></div></div>
          <div className="canvas-workspace"><div className="canvas-welcome"><span><Grip size={13} /> DRAG TO ARRANGE YOUR SCREENS</span></div><div className="screen-board">
            {screens.length === 0 && <div className="canvas-empty-state"><span><Sparkles size={16} /></span><b>Your screens will take shape here</b><small>AppForge is preparing a screen-by-screen plan in chat.</small></div>}
            {screens.map((screen, index) => <article className={`screen-card ${selectedScreen === screen ? "screen-card-selected" : ""}`} key={screen} draggable onDragStart={() => setDragged(index)} onDragOver={(event) => event.preventDefault()} onDrop={() => dropScreen(index)} onDragEnd={() => setDragged(null)} onClick={() => setSelectedScreen(screen)}>
              <div className="screen-card-head"><span className="screen-grip" title="Drag to arrange"><Grip size={15} /></span><b>{screen}</b><button aria-label={`${screen} options`}><Ellipsis size={15} /></button></div>
              {screenSpecs[screen] && <div className="generated-screen-spec"><b>GENERATED SPECIFICATION</b><p>{screenSpecs[screen]}</p></div>}
              <div className={`phone-frame phone-${index}`}><div className="phone-island" /><div className="phone-status"><span>9:41</span><span>● ● ▰</span></div>{screenSpecs[screen] ? <div className="phone-generated-copy"><small>GENERATED SCREEN</small><b>{screen}</b><p>{screenSpecs[screen]}</p></div> : index === 0 ? <div className="phone-content"><div className="phone-greeting"><span>MONDAY, MAY 20</span><b>Good morning,<br />Alexandra <i>✦</i></b><small>One small step at a time.</small></div><div className="phone-progress"><div><span>YOUR WEEK</span><b>4 of 6 days</b></div><div className="progress-ring"><span>67<small>%</small></span></div></div><div className="phone-task-title">Today’s habits <span>See all</span></div><div className="phone-task"><i className="task-check">✓</i><span>Morning meditation<small>10 min · Wellness</small></span><b>›</b></div><div className="phone-task"><i className="task-check task-done">✓</i><span>Drink some water<small>2 of 8 glasses · Health</small></span><b>›</b></div><div className="phone-task"><i className="task-check">✓</i><span>Read a few pages<small>15 min · Learning</small></span><b>›</b></div></div> : index === 1 ? <div className="phone-content discover-content"><span className="phone-kicker">FIND YOUR FLOW</span><b className="discover-title">A little inspiration</b><div className="discover-hero"><span>YOUR DAILY PAUSE</span><b>Make room<br />for good things.</b><i>✦</i></div><div className="phone-task-title">Explore <span>View all</span></div><div className="discover-cards"><i>☼<small>Mindfulness</small></i><i>↗<small>Movement</small></i></div><div className="phone-task"><i className="task-check">✦</i><span>Try a 5-minute reset<small>Just for you</small></span><b>›</b></div></div> : <div className="phone-content profile-content"><span className="phone-kicker">YOUR SPACE</span><div className="profile-avatar">A</div><b className="profile-name">Alexandra Morgan</b><small className="profile-since">A little better, every day</small><div className="profile-stats"><span><b>12</b> day streak</span><span><b>38</b> habits done</span></div><div className="phone-task-title">Your account</div>{["Your progress", "Reminders", "Preferences"].map((label) => <div className="phone-task" key={label}><i className="profile-item-icon">✦</i><span>{label}</span><b>›</b></div>)}</div>}<div className="phone-tabbar"><i>⌂<small>Today</small></i><i>◇<small>Explore</small></i><i>◷<small>Progress</small></i><i>○<small>You</small></i></div></div>
              <footer><Smartphone size={12} /> iPhone 15 <span>·</span> 393 × 852 <button aria-label="Preview screen"><Eye size={13} /></button></footer>
            </article>)}
            <button className="add-screen-card" onClick={() => { const next = `Screen ${screens.length + 1}`; setScreens((current) => [...current, next]); setSelectedScreen(next); }}><span><Plus size={17} /></span><b>Add a screen</b><small>or drag elements onto your canvas</small></button>
          </div></div>
          <div className="canvas-footer"><span><span className={busy ? "chat-status-spinner" : "canvas-live-dot"} /> {agentStatus}</span><span>Drag screens to arrange <Grip size={12} /></span></div>
        </section>

        <aside className="preview-panel">
          <div className="preview-heading"><div><span className="panel-eyebrow">LIVE OUTPUT</span><h2>Preview</h2></div><button className="workspace-icon-button" aria-label="Preview options"><Ellipsis size={17} /></button></div>
          <div className="preview-tabs" role="tablist" aria-label="Preview mode"><button className={tab === "preview" ? "active" : ""} role="tab" aria-selected={tab === "preview"} onClick={() => setTab("preview")}><Eye size={14} /> App Preview</button><button className={tab === "code" ? "active" : ""} role="tab" aria-selected={tab === "code"} onClick={() => setTab("code")}><Code2 size={14} /> Code</button></div>
          {tab === "preview" ? <div className="preview-content"><div className="preview-device-toolbar"><span><span className="preview-green-dot" /> Preview ready</span><div><button title="Device size"><Smartphone size={14} /><ChevronDown size={12} /></button><button title="Open larger preview"><Maximize2 size={13} /></button></div></div><div className="preview-stage"><div className="preview-phone"><div className="preview-notch" /><div className="preview-phone-status"><span>9:41</span><span>● ● ▰</span></div><div className="preview-phone-page"><div className="preview-hello"><small>MONDAY, MAY 20</small><b>Good morning,<br />Alexandra <i>✦</i></b><span>One small step at a time.</span></div><div className="preview-week"><small>YOUR WEEK</small><b>4 of 6 days</b><div><i /></div></div><div className="preview-habits-title">Today’s habits <small>See all</small></div>{["Morning meditation", "Drink some water", "Read a few pages"].map((habit, i) => <div className="preview-habit" key={habit}><span className={i === 1 ? "checked" : ""}>{i === 1 ? "✓" : ""}</span><div><b>{habit}</b><small>{["10 min · Wellness", "2 of 8 glasses · Health", "15 min · Learning"][i]}</small></div><i>›</i></div>)}</div><div className="preview-phone-nav"><span>⌂<small>Today</small></span><span>◇<small>Explore</small></span><span>◷<small>Progress</small></span><span>○<small>You</small></span></div></div></div><button className="expo-qr-card" onClick={() => setQrOpen(true)}><span className="expo-qr-icon"><QrCode size={17} /></span><span><b>Test on your phone</b><small>Scan Expo QR to open your app</small></span><ChevronRight size={15} /></button><div className="preview-build-note"><Sparkles size={13} /> Preview is a visual placeholder for your app.</div></div> : <div className="code-explorer"><div className="code-tree-top"><span>PROJECT FILES</span><button aria-label="File options"><Ellipsis size={15} /></button></div><div className="file-tree"><button className="tree-row folder-row" onClick={() => setExpanded((value) => !value)}>{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}<FolderOpen size={14} /><span>app</span></button>{expanded && <div className="tree-children"><button className="tree-row selected-file"><FileCode2 size={14} /><span>index.tsx</span></button><button className="tree-row"><FileCode2 size={14} /><span>explore.tsx</span></button><button className="tree-row"><FileCode2 size={14} /><span>profile.tsx</span></button></div>}<button className="tree-row folder-row"><ChevronRight size={14} /><Folder size={14} /><span>components</span></button><button className="tree-row folder-row"><ChevronRight size={14} /><Folder size={14} /><span>assets</span></button><div className="tree-separator" /><button className="tree-row"><FileJson2 size={14} /><span>package.json</span></button><button className="tree-row"><FileCode2 size={14} /><span>app.json</span></button><button className="tree-row"><FileText size={14} /><span>README.md</span></button></div><div className="code-placeholder"><div><Code2 size={22} /><span>Select a file</span><small>Choose a file from the explorer<br />to view your app code.</small></div></div><div className="code-footer"><span className="canvas-live-dot" /> Code will appear here when generated</div></div>}
        </aside>
      </div>
      {qrOpen && <div className="qr-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setQrOpen(false); }}><section className="qr-dialog" role="dialog" aria-modal="true" aria-labelledby="qr-title"><button className="qr-close" aria-label="Close" onClick={() => setQrOpen(false)}><X size={17} /></button><div className="qr-dialog-icon"><QrCode size={20} /></div><span className="panel-eyebrow">EXPO GO</span><h2 id="qr-title">Test on your device</h2><p>Scan this code with the Expo Go app to preview your mobile app on a real device.</p><div className="qr-placeholder"><div className="qr-corners"><i /><i /><i /><i /></div><QrCode size={65} strokeWidth={1.2} /></div><div className="qr-unavailable"><span />Your Expo preview will appear here</div><button className="qr-done" onClick={() => setQrOpen(false)}>Done</button></section></div>}
    </main>
  );
}
