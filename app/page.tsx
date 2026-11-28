"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle, ArrowDown, ArrowRight, ArrowUp, Code2, FileText, LoaderCircle,
  ImagePlus, Layers3, LayoutDashboard, Menu, MessageSquareText,
  Paperclip, Plus, Sparkles, WandSparkles, X,
} from "lucide-react";
import { AuthDialog } from "@/components/auth-dialog";
import type { AuthMode, AuthResult, SocialProvider } from "@/components/auth-dialog";

type Attachment = { id: string; name: string; type: string; file: File; url?: string };
type Project = { id?: number; title: string; description: string; status?: string; tone: string; icon: string; updated: string };

const allowedAssetTypes = new Set([
  "image/jpeg", "image/png", "image/webp", "application/pdf", "text/plain", "text/markdown",
]);
const maxAssetSize = 10 * 1024 * 1024;
const maxAssetCount = 8;
const maxTotalAssetSize = 30 * 1024 * 1024;

const suggestions = [
  { icon: "✦", label: "A mindful habit tracker", prompt: "Build a mindful habit tracker with daily streaks, gentle reminders, and a calming progress view." },
  { icon: "◈", label: "A neighborhood guide", prompt: "Create a neighborhood guide app with local favorites, map pins, and community recommendations." },
  { icon: "⌁", label: "My next big idea", prompt: "I have an idea for an app. Help me turn it into a clear plan with a beautiful mobile interface." },
];

const showcase: Project[] = [
  { title: "Sunday Studio", description: "A calmer way to plan your week, one small ritual at a time.", tone: "lavender", icon: "✳", updated: "Lifestyle · 2.4k remixes" },
  { title: "Local Loop", description: "Find the independent spots your neighbors can’t stop talking about.", tone: "mint", icon: "◎", updated: "Discovery · 1.8k remixes" },
  { title: "Pocket Pantry", description: "Turn what’s in your kitchen into something worth looking forward to.", tone: "peach", icon: "◒", updated: "Food & drink · 986 remixes" },
];

export default function Home() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [authUser, setAuthUser] = useState<AuthResult["user"] | null>(null);
  const [credits, setCredits] = useState(0);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("sign-in");
  const [projects, setProjects] = useState<Project[]>([]);
  const [notice, setNotice] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [sendStatus, setSendStatus] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const objectUrls = useRef(new Set<string>());
  const pendingPrompt = useRef<string | null>(null);
  const sending = useRef(false);
  const createProjectRef = useRef<((value: string, afterAuthentication?: boolean) => Promise<void>) | null>(null);

  const loadProjects = useCallback(async () => {
    try {
      const response = await fetch("/api/cloudhike/projects", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json() as { projects?: Project[] };
      setProjects(Array.isArray(data.projects) ? data.projects : []);
    } catch {
      // Keep the workspace usable if loading projects fails temporarily.
    }
  }, []);

  const createProject = useCallback(async (value: string, afterAuthentication = false) => {
    if (!authUser && !afterAuthentication) {
      pendingPrompt.current = value;
      setAuthMode("sign-in");
      setAuthDialogOpen(true);
      return;
    }
    if (sending.current) return;
    sending.current = true;
    setNotice("");
    setSendStatus("Creating your project…");
    let projectId: number | undefined;
    try {
      const response = await fetch("/api/cloudhike/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prompt: value.trim(),
          assets: attachments.map(({ id, name, type, file }) => ({ id, name, type, size: file.size })),
        }),
      });
      const result = await response.json().catch(() => null) as {
        project?: { id: number; status: string };
        uploads?: { attachmentId: string; url: string; type: string }[];
        error?: string;
      } | null;
      if (response.status === 401) {
        pendingPrompt.current = value;
        setAuthMode("sign-in");
        setAuthDialogOpen(true);
        return;
      }
      if (!response.ok || !result?.project) throw new Error(result?.error || "Unable to create the project. Please try again.");
      projectId = result.project.id;

      if (attachments.length) {
        const uploads = result.uploads ?? [];
        if (uploads.length !== attachments.length) throw new Error("The upload could not be started. Please try again.");
        for (const [index, target] of uploads.entries()) {
          const attachment = attachments.find((item) => item.id === target.attachmentId);
          if (!attachment) throw new Error("A selected file could not be matched for upload.");
          setSendStatus(`Uploading reference assets (${index + 1}/${uploads.length})…`);
          const uploaded = await fetch(target.url, {
            method: "PUT",
            headers: { "content-type": attachment.type },
            body: attachment.file,
          });
          if (!uploaded.ok) throw new Error(`Upload failed for ${attachment.name}. Please try again.`);
        }
        setSendStatus("Verifying your reference assets…");
        const finished = await fetch(`/api/cloudhike/projects/${projectId}/complete`, { method: "POST" });
        const completion = await finished.json().catch(() => null) as { error?: string } | null;
        if (!finished.ok) throw new Error(completion?.error || "Unable to finish uploading your assets.");
      }

      setSendStatus("Project created. Opening your workspace…");
      router.push(`/workspace/${projectId}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to save your project. Please try again.");
      if (projectId) {
        await fetch(`/api/cloudhike/projects/${projectId}/fail`, { method: "POST" }).catch(() => undefined);
      }
    } finally {
      sending.current = false;
      setSendStatus("");
    }
  }, [attachments, authUser, router]);
  createProjectRef.current = createProject;

  useEffect(() => {
    let active = true;
    async function loadSession() {
      try {
        const response = await fetch("/api/cloudhike/auth/session", { cache: "no-store" });
        if (!response.ok) {
          const result = await response.json().catch(() => null) as { error?: string } | null;
          throw new Error(result?.error || "Unable to check your sign-in status.");
        }
        const session = await response.json() as { user?: AuthResult["user"] | null; credits?: number };
        if (!active) return;
        if (!session.user) {
          const savedPrompt = window.sessionStorage.getItem("appforge-pending-prompt");
          if (savedPrompt) {
            setPrompt(savedPrompt);
            pendingPrompt.current = savedPrompt;
          }
          return;
        }
        setAuthUser(session.user);
        setCredits(Number.isInteger(session.credits) ? session.credits! : 0);
        setIsSignedIn(true);
        void loadProjects();
        const queuedPrompt = window.sessionStorage.getItem("appforge-pending-prompt");
        if (queuedPrompt) {
          window.sessionStorage.removeItem("appforge-pending-prompt");
          void createProjectRef.current?.(queuedPrompt, true);
        }
      } catch (error) {
        if (active) {
          setNotice(error instanceof Error
            ? `Sign-in check failed: ${error.message}`
            : "Sign-in check failed. Please try again.");
        }
      } finally {
        if (active) setSessionLoaded(true);
      }
    }
    void loadSession();
    return () => { active = false; };
  }, [loadProjects]);

  useEffect(() => () => {
    objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
    objectUrls.current.clear();
  }, []);

  function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (attachments.length + files.length > maxAssetCount) {
      setNotice(`Attach up to ${maxAssetCount} files per project.`);
      return;
    }
    if (files.some((file) => !allowedAssetTypes.has(file.type) || file.size <= 0 || file.size > maxAssetSize)) {
      setNotice("Choose JPEG, PNG, WebP, PDF, Markdown, or text files up to 10 MB each.");
      return;
    }
    const totalSize = attachments.reduce((sum, item) => sum + item.file.size, 0) + files.reduce((sum, file) => sum + file.size, 0);
    if (totalSize > maxTotalAssetSize) {
      setNotice("Selected files must total 30 MB or less.");
      return;
    }
    const newAttachments = files.map((file) => {
      const url = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
      if (url) objectUrls.current.add(url);
      return {
        id: crypto.randomUUID(),
        name: file.name,
        type: file.type,
        file,
        url,
      };
    });
    setAttachments((current) => [...current, ...newAttachments]);
    setNotice("");
  }

  function removeAttachment(attachment: Attachment) {
    if (attachment.url) {
      URL.revokeObjectURL(attachment.url);
      objectUrls.current.delete(attachment.url);
    }
    setAttachments((current) => current.filter((item) => item.id !== attachment.id));
  }

  function submitPrompt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = prompt.trim();
    if (!value || !sessionLoaded) return;
    if (!authUser) {
      pendingPrompt.current = value;
      setAuthMode("sign-in");
      setAuthDialogOpen(true);
      return;
    }
    void createProject(value);
  }

  const completeAuthentication = useCallback((result: AuthResult) => {
    setAuthUser(result.user);
    setCredits(result.credits);
    setIsSignedIn(true);
    setAuthDialogOpen(false);
    const queuedPrompt = pendingPrompt.current ?? window.sessionStorage.getItem("appforge-pending-prompt");
    pendingPrompt.current = null;
    window.sessionStorage.removeItem("appforge-pending-prompt");
    if (queuedPrompt) void createProject(queuedPrompt, true);
    else void loadProjects();
  }, [createProject, loadProjects]);

  function startSocialSignIn(provider: SocialProvider) {
    if (pendingPrompt.current) {
      window.sessionStorage.setItem("appforge-pending-prompt", pendingPrompt.current);
    }
    return window.open(
      `/api/cloudhike/auth/social/${provider}`,
      `appforge-${provider}-sign-in`,
      "popup,width=480,height=680,resizable,scrollbars",
    ) !== null;
  }

  useEffect(() => {
    async function handleSocialSignIn(event: MessageEvent) {
      if (event.origin !== window.location.origin || !event.data || typeof event.data !== "object" || !("type" in event.data) || event.data.type !== "appforge-cloudhike-auth-complete") return;
      try {
        const response = await fetch("/api/cloudhike/auth/session", { cache: "no-store" });
        if (!response.ok) throw new Error("Could not load your new session.");
        const session = await response.json() as { user?: AuthResult["user"] | null; credits?: number };
        if (!session.user) throw new Error("Could not verify your new session.");
        completeAuthentication({ user: session.user, credits: Number.isInteger(session.credits) ? session.credits! : 0 });
      } catch {
        setNotice("Sign-in completed, but AppForge couldn’t refresh your session. Please try again.");
      }
    }
    window.addEventListener("message", handleSocialSignIn);
    return () => window.removeEventListener("message", handleSocialSignIn);
  }, [completeAuthentication]);

  async function signOut() {
    await fetch("/api/cloudhike/auth/sign-out", { method: "POST" }).catch(() => undefined);
    setAuthUser(null);
    setCredits(0);
    setIsSignedIn(false);
    setProjects([]);
    setNotice("");
  }

  function openAuth(mode: AuthMode) {
    setAuthMode(mode);
    setAuthDialogOpen(true);
  }

  function useSuggestion(value: string) {
    setPrompt(value);
    document.getElementById("idea-prompt")?.focus();
  }

  return (
    <main className="appforge">
      <header className="topbar">
        <div className="nav-inner">
          <a className="brand" href="#home" aria-label="AppForge home">
            <span className="brand-mark"><Layers3 size={19} strokeWidth={2.4} /></span>
            <span>AppForge</span>
          </a>
          <nav className={`nav-links ${mobileMenuOpen ? "nav-links-open" : ""}`} aria-label="Main navigation">
            <a href="#explore" onClick={() => setMobileMenuOpen(false)}>Explore</a>
            <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)}>How it works</a>
            <a href="#projects" onClick={() => setMobileMenuOpen(false)}>My projects</a>
          </nav>
          <div className="nav-actions">
            {authUser && <span className="credit-count"><Sparkles size={13} />{credits} credits</span>}
            <button className="sign-in" onClick={() => authUser ? signOut() : openAuth("sign-in")}>
              {authUser ? <><span className="avatar">{authUser.name.slice(0, 1).toUpperCase()}</span><span>{authUser.name}</span><span className="sign-out-label">Sign out</span></> : "Sign in"}
            </button>
            {!authUser && <button className="nav-cta" onClick={() => openAuth("sign-up")}>Get started <ArrowRight size={15} /></button>}
          </div>
          <button className="mobile-menu" aria-label="Toggle navigation" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen((value) => !value)}>
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </header>

      <section className="hero" id="home">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-sparkle"><Sparkles size={13} /></span> YOUR IDEA, BEAUTIFULLY BUILT</div>
          <h1>What will you<br className="desktop-break" /> <span>make today?</span></h1>
          <p className="hero-subtitle">Describe the app you have in mind. Our AI turns your words into a working first draft.</p>
        </div>

        <form className="prompt-card" onSubmit={submitPrompt}>
          <label className="sr-only" htmlFor="idea-prompt">Describe the app you want to build</label>
          <textarea id="idea-prompt" value={prompt} onChange={(event) => { setPrompt(event.target.value); setNotice(""); }} placeholder="I want to build an app that…" rows={3} disabled={Boolean(sendStatus)} />
          {attachments.length > 0 && <div className="attachment-list" aria-label="Attached files">
            {attachments.map((file) => <div className="attachment" key={file.id}>
              {file.url ? <img src={file.url} alt="" /> : <span className="file-icon"><FileText size={16} /></span>}
              <span className="attachment-name">{file.name}</span>
              <button type="button" aria-label={`Remove ${file.name}`} disabled={Boolean(sendStatus)} onClick={() => removeAttachment(file)}><X size={14} /></button>
            </div>)}
          </div>}
          <div className="prompt-footer">
            <div className="prompt-tools">
              <button type="button" className="attach-button" disabled={Boolean(sendStatus)} onClick={() => fileInput.current?.click()}><Paperclip size={16} /><span>{attachments.length ? `Attach (${attachments.length})` : "Attach"}</span></button>
              <span className="tool-divider" />
              <span className="prompt-hint"><WandSparkles size={15} /> AI app builder</span>
            </div>
            <button className="send-button" type="submit" disabled={!prompt.trim() || !sessionLoaded || Boolean(sendStatus)} aria-label="Send prompt">{sendStatus ? <LoaderCircle size={18} className="spinner" /> : <ArrowUp size={19} />}</button>
          </div>
          <input ref={fileInput} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,text/plain,text/markdown,.md" className="sr-only" onChange={addFiles} />
        </form>
        <div className="prompt-footnote"><span className="secure-dot" /> Start with a sentence. Refine as you go.</div>
        {sendStatus && <div className="notice" role="status"><LoaderCircle size={14} className="spinner" />{sendStatus}</div>}
        {notice && <div className="notice notice-error" role="alert"><AlertCircle size={15} />{notice}{!authUser && <button onClick={() => openAuth("sign-in")}>Sign in <ArrowRight size={13} /></button>}</div>}

        <div className="suggestions">
          <div className="suggestions-heading"><span>NEED A LITTLE INSPIRATION?</span><ArrowDown size={13} /></div>
          <div className="suggestion-list">
            {suggestions.map((item) => <button className="suggestion-chip" key={item.label} onClick={() => useSuggestion(item.prompt)}>
              <span className="chip-icon">{item.icon}</span>{item.label}<ArrowRight className="chip-arrow" size={14} />
            </button>)}
          </div>
        </div>
      </section>

      <section className="projects-section" id="projects">
        <div className="section-topline" id="explore">
          <div>
            <div className="section-kicker">{isSignedIn ? "YOUR WORKSPACE" : "MADE WITH APPFORGE"}</div>
            <h2>{isSignedIn ? "My projects" : "A little inspiration"}</h2>
            <p>{isSignedIn ? "Pick up where you left off, or start something new." : "Real ideas, brought to life by the community."}</p>
          </div>
          {isSignedIn ? <button className="view-all" onClick={() => { setPrompt(""); document.getElementById("idea-prompt")?.focus(); }}><Plus size={16} /> New project</button> : <a className="view-all" href="#explore">Explore all <ArrowRight size={15} /></a>}
        </div>

        <div className="project-grid">
          {(isSignedIn ? projects : showcase).map((project, index) => <article className="project-card" key={`${project.title}-${index}`}>
            <div className={`project-art ${project.tone}`}>
              <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
              <div className="mock-phone"><div className="phone-camera" /><div className="mock-ui-top"><span>{project.icon}</span><i /><i /></div><div className="mock-ui-copy"><small>GOOD THINGS TAKE TIME</small><b>{project.title}</b><span /></div><div className="mock-ui-blocks"><i /><i /><i /></div><div className="mock-ui-nav"><i /><i /><i /><i /></div></div>
              <span className="art-badge"><Sparkles size={12} /> AI crafted</span>
              {!isSignedIn && <button className="remix-button" aria-label={`Try ${project.title}`} onClick={() => useSuggestion(`Make an app inspired by ${project.title}: ${project.description}`)}><ArrowUp size={15} /></button>}
            </div>
            <div className="project-info"><div><h3>{project.title}</h3><p>{project.description}</p></div><button className="project-more" aria-label={`More about ${project.title}`}><ArrowRight size={16} /></button></div>
            <div className="project-meta"><span><span className="mini-avatar">{isSignedIn ? authUser?.name.slice(0, 1).toUpperCase() : ["J", "M", "A"][index % 3]}</span>{project.updated}</span><span className="project-type"><Code2 size={13} /> Mobile app</span></div>
          </article>)}
        </div>
        {!isSignedIn && <div className="community-note"><span className="avatar-stack"><i>J</i><i>M</i><i>A</i><i>+</i></span><span>Join <b>12,000+</b> makers turning ideas into apps</span><button onClick={() => openAuth("sign-up")}>Make yours <ArrowRight size={14} /></button></div>}
        {isSignedIn && projects.length === 0 && <div className="empty-projects"><div className="empty-icon"><LayoutDashboard size={22} /></div><h3>Your next idea starts here</h3><p>Tell AppForge what you’d like to make and your projects will show up here.</p><button onClick={() => document.getElementById("idea-prompt")?.focus()}>Describe an idea <ArrowRight size={14} /></button></div>}
      </section>

      <section className="how-section" id="how-it-works"><div className="how-inner"><div className="how-heading"><span className="section-kicker">SIMPLE BY DESIGN</span><h2>From idea to app,<br /><span>in a few words.</span></h2><p>No blank canvas. No steep learning curve. Just you and a good idea.</p></div><div className="steps"><div className="step"><span className="step-number">01</span><div className="step-icon"><MessageSquareText size={18} /></div><h3>Tell us what you imagine</h3><p>A sentence, a sketch, or a reference. Start wherever you are.</p></div><div className="step"><span className="step-number">02</span><div className="step-icon"><WandSparkles size={18} /></div><h3>Let AI make the first draft</h3><p>AppForge shapes your idea into a working mobile app.</p></div><div className="step"><span className="step-number">03</span><div className="step-icon"><ImagePlus size={18} /></div><h3>Make it yours</h3><p>Keep refining until it feels just right, then share it.</p></div></div></div></section>

      <footer className="footer"><a className="brand footer-brand" href="#home"><span className="brand-mark"><Layers3 size={17} strokeWidth={2.4} /></span><span>AppForge</span></a><span>Good ideas deserve to be apps.</span><a href="#home">Back to top ↑</a></footer>

      <AuthDialog
        open={authDialogOpen}
        mode={authMode}
        onOpenChange={setAuthDialogOpen}
        onModeChange={setAuthMode}
        onAuthenticated={completeAuthentication}
        onSocialSignIn={startSocialSignIn}
      />

      <style jsx>{`
        .appforge{--ink:#24252b;--muted:#858690;--line:#ececf0;--purple:#635bdf;--purple-dark:#5149c9;min-height:100vh;background:#fff;color:var(--ink);font-family:Arial,Helvetica,sans-serif;overflow:hidden}
        *{box-sizing:border-box}button,a,textarea{font:inherit}button{color:inherit}.topbar{height:76px;border-bottom:1px solid #f0f0f2;background:rgba(255,255,255,.92);position:relative;z-index:5}.nav-inner{max-width:1160px;height:100%;padding:0 26px;margin:auto;display:flex;align-items:center}.brand{display:inline-flex;align-items:center;gap:10px;color:#25252b;text-decoration:none;font-size:18px;font-weight:750;letter-spacing:-.6px}.brand-mark{width:34px;height:34px;border-radius:11px;background:#655de5;color:white;display:grid;place-items:center;box-shadow:0 4px 10px #645ce533}.nav-links{display:flex;align-items:center;gap:34px;margin-left:72px}.nav-links a,.footer>a:last-child{color:#6f707a;text-decoration:none;font-size:13px;font-weight:550;transition:color .18s}.nav-links a:hover,.footer>a:last-child:hover{color:var(--purple)}.nav-actions{margin-left:auto;display:flex;align-items:center;gap:20px}.sign-in{border:0;background:transparent;display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer}.sign-in:hover{color:var(--purple)}.avatar{width:27px;height:27px;border-radius:50%;background:#eeeaff;color:#6259d8;display:grid;place-items:center;font-weight:700}.nav-cta{display:flex;align-items:center;gap:8px;background:var(--purple);color:white;border:0;border-radius:8px;padding:11px 15px;font-size:12px;font-weight:650;cursor:pointer;box-shadow:0 3px 8px #635bdf2b;transition:background .18s,transform .18s}.nav-cta:hover,.send-button:hover{background:var(--purple-dark);transform:translateY(-1px)}.mobile-menu{display:none}
        .hero{position:relative;padding:78px 24px 64px;text-align:center;background:radial-gradient(ellipse at 50% 4%,#f3f1ff 0,rgba(250,249,255,.7) 25%,transparent 58%),linear-gradient(#fff,#fdfdff)}.hero:before,.hero:after{content:"";position:absolute;width:270px;height:270px;border:1px solid #edeaff;border-radius:50%;opacity:.65;pointer-events:none}.hero:before{left:-197px;top:180px}.hero:after{right:-206px;top:54px;width:330px;height:330px}.hero-copy,.prompt-card,.suggestions,.prompt-footnote,.notice{position:relative;z-index:1}.eyebrow{display:inline-flex;align-items:center;gap:7px;font-size:10px;letter-spacing:1.65px;font-weight:700;color:#6965a9;background:#f3f1ff;border:1px solid #e7e4ff;border-radius:99px;padding:7px 11px}.eyebrow-sparkle{display:grid;place-items:center;color:#6b62e7}.hero h1{font-size:clamp(42px,5.6vw,64px);line-height:1.04;letter-spacing:-3.2px;margin:20px 0 14px;font-weight:760;color:#25252b}.hero h1 span{color:var(--purple)}.hero-subtitle{max-width:510px;margin:0 auto;color:#777985;font-size:15px;line-height:1.7}.prompt-card{max-width:660px;margin:32px auto 0;background:white;border:1px solid #e9e8ef;border-radius:14px;padding:17px 17px 13px;text-align:left;box-shadow:0 15px 45px #2724530c,0 2px 8px #27245308;transition:border-color .2s,box-shadow .2s}.prompt-card:focus-within{border-color:#c8c4fa;box-shadow:0 15px 45px #5149c91a,0 0 0 3px #635bdf0c}.prompt-card textarea{width:100%;resize:vertical;min-height:85px;max-height:210px;border:0;outline:0;background:transparent;color:#292a31;font-size:15px;line-height:1.6;padding:2px 2px 12px}.prompt-card textarea::placeholder{color:#a2a3ad}.prompt-footer{border-top:1px solid #f0eff3;padding-top:11px;display:flex;align-items:center;justify-content:space-between}.prompt-tools{display:flex;align-items:center;gap:12px}.attach-button{display:flex;align-items:center;gap:7px;background:white;border:1px solid #e9e8ee;border-radius:7px;color:#676873;padding:7px 10px;font-size:11px;font-weight:600;cursor:pointer;transition:border .15s,color .15s}.attach-button:hover{border-color:#c3bff6;color:var(--purple)}.tool-divider{height:17px;width:1px;background:#e9e8ee}.prompt-hint{display:flex;align-items:center;gap:6px;color:#858591;font-size:11px}.prompt-hint :global(svg){color:#8279e9}.send-button{width:35px;height:35px;border:0;border-radius:9px;background:var(--purple);color:#fff;display:grid;place-items:center;cursor:pointer;transition:background .18s,transform .18s}.send-button:disabled{background:#d9d7eb;color:white;cursor:not-allowed;transform:none}.prompt-footnote{display:flex;justify-content:center;align-items:center;gap:7px;margin:12px auto 0;color:#9a9aa4;font-size:10px}.secure-dot{width:6px;height:6px;border-radius:50%;background:#66c39a}.attachment-list{display:flex;gap:8px;flex-wrap:wrap;padding:0 0 12px}.attachment{height:43px;display:flex;align-items:center;gap:7px;max-width:200px;padding:4px 7px;border:1px solid #ecebf1;border-radius:8px;background:#fbfbfd;color:#676873;font-size:10px}.attachment img,.file-icon{width:32px;height:32px;object-fit:cover;border-radius:5px;background:#f0eff9;display:grid;place-items:center}.attachment-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:118px}.attachment button{display:grid;place-items:center;border:0;background:none;color:#9696a0;cursor:pointer;padding:3px}.suggestions{margin:34px auto 0}.suggestions-heading{display:flex;align-items:center;justify-content:center;gap:9px;color:#9898a3;font-size:9px;letter-spacing:1.35px;font-weight:700}.suggestions-heading svg{color:#aaa9b4}.suggestion-list{margin:14px auto 0;display:flex;align-items:center;justify-content:center;gap:9px;flex-wrap:wrap}.suggestion-chip{display:flex;align-items:center;gap:8px;background:white;border:1px solid #eae9ef;border-radius:8px;padding:9px 11px;color:#555660;font-size:11px;font-weight:550;box-shadow:0 2px 5px #2a294008;cursor:pointer;transition:all .16s}.suggestion-chip:hover{border-color:#d1cdf9;color:var(--purple);transform:translateY(-2px);box-shadow:0 5px 12px #5149c912}.chip-icon{width:20px;height:20px;border-radius:6px;background:#f2f0ff;color:#7067e2;display:grid;place-items:center;font-size:12px}.chip-arrow{color:#b3b2bc;transition:transform .16s}.suggestion-chip:hover .chip-arrow{transform:translateX(2px);color:var(--purple)}.notice{display:flex;align-items:center;justify-content:center;gap:7px;margin:14px auto 0;color:#408764;font-size:12px}.notice button{display:inline-flex;align-items:center;gap:4px;color:var(--purple);border:0;background:none;font-size:11px;font-weight:650;cursor:pointer}
        .projects-section{max-width:1160px;padding:55px 26px 72px;margin:0 auto}.section-topline{display:flex;align-items:flex-end;justify-content:space-between;margin-bottom:22px}.section-kicker{font-size:9px;letter-spacing:1.5px;font-weight:750;color:#8179d9}.section-topline h2{font-size:23px;letter-spacing:-.7px;margin:7px 0 5px;color:#292a30}.section-topline p{margin:0;color:#888994;font-size:12px}.view-all{display:inline-flex;align-items:center;gap:7px;text-decoration:none;border:1px solid #e8e7ee;border-radius:7px;padding:9px 11px;color:#575861;background:white;font-size:11px;font-weight:600;cursor:pointer;transition:all .18s}.view-all:hover{border-color:#c7c3f5;color:var(--purple)}.project-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.project-card{border:1px solid #ebeaef;border-radius:11px;background:white;overflow:hidden;transition:transform .2s,box-shadow .2s,border .2s}.project-card:hover{transform:translateY(-3px);border-color:#dfdded;box-shadow:0 12px 25px #22213a0b}.project-art{height:198px;position:relative;overflow:hidden;display:grid;place-items:center}.project-art.lavender{background:linear-gradient(140deg,#efedff,#e4e1fc)}.project-art.mint{background:linear-gradient(140deg,#e4f5ed,#d6eee4)}.project-art.peach{background:linear-gradient(140deg,#fff0e7,#f8ded0)}.project-art.blue{background:linear-gradient(140deg,#e3efff,#d8e4fb)}.art-orbit{position:absolute;width:235px;height:235px;border:1px solid #ffffff8a;border-radius:50%}.orbit-one{transform:translate(-70px,55px)}.orbit-two{width:315px;height:315px;transform:translate(116px,-108px)}.mock-phone{position:relative;z-index:1;width:132px;height:181px;border:4px solid #30313a;border-bottom-width:5px;border-radius:19px 19px 4px 4px;background:#fff;padding:15px 11px 9px;box-shadow:0 13px 22px #23213d2a;transform:rotate(-3deg) translateY(13px);overflow:hidden}.phone-camera{position:absolute;top:5px;left:50%;width:20px;height:4px;border-radius:4px;background:#34343b;transform:translateX(-50%)}.mock-ui-top{display:flex;align-items:center;gap:6px;font-size:12px;color:#7065de}.mock-ui-top span{font-weight:800}.mock-ui-top i{width:10px;height:10px;border-radius:50%;background:#f0eff5;margin-left:auto}.mock-ui-top i:last-child{margin-left:-3px}.mock-ui-copy{margin-top:17px;display:flex;flex-direction:column;gap:5px;text-align:left}.mock-ui-copy small{font-size:5px;font-weight:700;letter-spacing:1px;color:#888895}.mock-ui-copy b{font-size:12px;line-height:1.15;letter-spacing:-.3px;color:#30313a}.mock-ui-copy span{margin-top:1px;width:50px;height:3px;border-radius:3px;background:#e2e0ed}.mock-ui-blocks{display:flex;gap:5px;margin-top:13px}.mock-ui-blocks i{height:34px;flex:1;border-radius:5px;background:linear-gradient(145deg,#edebff,#d9d5f8)}.mock-ui-blocks i:nth-child(2){background:linear-gradient(145deg,#edf8f2,#d5ebdf)}.mock-ui-blocks i:nth-child(3){background:linear-gradient(145deg,#fff1e8,#f5ddd0)}.mock-ui-nav{display:flex;justify-content:space-around;margin-top:11px}.mock-ui-nav i{width:9px;height:3px;border-radius:3px;background:#dddce6}.mock-ui-nav i:first-child{background:#766be1}.art-badge{position:absolute;right:12px;top:12px;display:flex;gap:5px;align-items:center;background:#ffffffcf;backdrop-filter:blur(5px);border:1px solid #ffffffb5;border-radius:6px;padding:6px 8px;color:#686575;font-size:9px;font-weight:600}.art-badge :global(svg){color:#877ce5}.remix-button{position:absolute;right:12px;bottom:12px;width:29px;height:29px;border:0;border-radius:8px;background:white;color:#655bdb;display:grid;place-items:center;box-shadow:0 3px 8px #21203a20;cursor:pointer;transition:transform .18s}.remix-button:hover{transform:translateY(-2px)}.project-info{display:flex;justify-content:space-between;align-items:center;padding:14px 14px 10px}.project-info h3{margin:0 0 5px;font-size:13px;color:#2f3036;letter-spacing:-.2px}.project-info p{margin:0;color:#858691;font-size:10px;line-height:1.5}.project-more{flex:0 0 auto;margin-left:10px;width:28px;height:28px;border:1px solid #eeedf2;border-radius:7px;background:white;color:#8b8b96;display:grid;place-items:center;cursor:pointer}.project-more:hover{color:var(--purple);border-color:#d0ccf8}.project-meta{border-top:1px solid #f2f1f4;margin:0 14px;padding:10px 0;display:flex;align-items:center;justify-content:space-between;color:#92929b;font-size:9px}.project-meta>span:first-child{display:flex;align-items:center;gap:6px}.mini-avatar{width:18px;height:18px;border-radius:50%;display:grid;place-items:center;background:#eeeaff;color:#7168d8;font-size:8px;font-weight:700}.project-type{display:flex;align-items:center;gap:4px}.community-note{display:flex;align-items:center;justify-content:center;gap:12px;margin:24px auto 0;color:#858691;font-size:11px}.community-note b{color:#51515c}.avatar-stack{display:flex;padding-left:5px}.avatar-stack i{width:22px;height:22px;border:2px solid white;margin-left:-5px;border-radius:50%;background:#f1e8fc;color:#7562a3;display:grid;place-items:center;font-size:8px;font-style:normal;font-weight:700}.avatar-stack i:nth-child(2){background:#e1f2e8;color:#56836a}.avatar-stack i:nth-child(3){background:#ffe9de;color:#a5684e}.avatar-stack i:nth-child(4){background:#eeedff;color:#635bdf}.community-note button,.empty-projects button{display:flex;align-items:center;gap:6px;background:transparent;border:0;color:var(--purple);font-size:10px;font-weight:650;cursor:pointer}.empty-projects{padding:35px 15px;text-align:center;border:1px dashed #e5e3ef;border-radius:11px}.empty-icon{width:44px;height:44px;display:grid;place-items:center;margin:auto;border-radius:12px;background:#f2f0ff;color:#6d63dc}.empty-projects h3{font-size:14px;margin:12px 0 5px}.empty-projects p{font-size:11px;color:#858691;margin:0 auto 12px}.empty-projects button{margin:auto}
        .how-section{background:#fafafd;border-top:1px solid #f0eff4;border-bottom:1px solid #f0eff4}.how-inner{max-width:1160px;margin:auto;padding:55px 26px 60px;display:grid;grid-template-columns:.85fr 1.6fr;gap:65px;align-items:center}.how-heading h2{font-size:31px;line-height:1.12;letter-spacing:-1.4px;margin:10px 0;color:#292a30}.how-heading h2 span{color:var(--purple)}.how-heading p{color:#858691;font-size:12px;line-height:1.6;max-width:245px;margin:0}.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:23px}.step{position:relative}.step-number{position:absolute;right:2px;top:0;color:#d3d1df;font-size:10px;font-weight:700;letter-spacing:.6px}.step-icon{width:34px;height:34px;border:1px solid #e7e5f1;border-radius:9px;background:#fff;color:#7167dc;display:grid;place-items:center;margin-bottom:14px}.step h3{font-size:12px;margin:0 0 6px;color:#383941}.step p{font-size:10px;line-height:1.65;color:#898a94;margin:0}.footer{max-width:1160px;padding:21px 26px;margin:auto;display:flex;align-items:center;justify-content:space-between}.footer .brand{font-size:14px}.footer .brand-mark{width:27px;height:27px;border-radius:8px}.footer>span{font-size:10px;color:#a0a0a8}.footer>a:last-child{font-size:10px}
        .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
        @media(max-width:760px){.nav-inner{padding:0 20px}.nav-links{gap:20px;margin-left:38px}.hero{padding-top:64px}.project-art{height:170px}.how-inner{grid-template-columns:1fr;gap:28px}.how-heading br{display:none}.how-heading p{max-width:400px}}
        @media(max-width:580px){.topbar{height:64px}.brand{font-size:16px}.brand-mark{width:31px;height:31px}.nav-actions{margin-left:auto;margin-right:12px;gap:10px}.nav-cta{padding:9px 10px;font-size:10px}.sign-in{font-size:11px}.mobile-menu{display:grid;place-items:center;width:32px;height:32px;border:1px solid #ecebf0;border-radius:8px;background:white;color:#595a64}.nav-links{display:none;position:absolute;top:63px;left:0;right:0;padding:10px 20px 16px;margin:0;gap:0;flex-direction:column;align-items:stretch;background:#fff;border-bottom:1px solid #ecebf0;box-shadow:0 8px 14px #2928320a}.nav-links-open{display:flex}.nav-links a{padding:11px 4px}.hero{padding:55px 19px 48px}.hero:before,.hero:after{opacity:.3}.hero h1{font-size:45px;letter-spacing:-2.4px}.hero-subtitle{font-size:13px;max-width:345px}.prompt-card{margin-top:25px;padding:14px 13px 11px}.prompt-card textarea{font-size:13px}.prompt-hint{font-size:10px}.suggestions{margin-top:28px}.suggestion-list{max-width:365px}.suggestion-chip{font-size:10px;padding:8px 9px}.projects-section{padding:42px 19px 52px}.section-topline{align-items:flex-start}.section-topline h2{font-size:21px}.section-topline p{font-size:11px;max-width:245px;line-height:1.5}.view-all{font-size:10px;padding:8px;white-space:nowrap;margin-top:14px}.project-grid{grid-template-columns:1fr;gap:13px}.project-art{height:190px}.project-info h3{font-size:13px}.project-info p{font-size:10px}.community-note{flex-wrap:wrap;gap:8px;font-size:10px}.how-inner{padding:42px 20px}.how-heading h2{font-size:27px}.steps{grid-template-columns:1fr;gap:17px}.step{padding-left:48px;min-height:40px}.step-icon{position:absolute;left:0;top:0;margin:0}.step-number{right:0;top:1px}.step h3{padding-top:2px}.footer{padding:17px 19px}.footer>span{display:none}}
        @media(prefers-reduced-motion:reduce){*,*:before,*:after{scroll-behavior:auto!important;transition:none!important}}
      `}</style>
    </main>
  );
}
