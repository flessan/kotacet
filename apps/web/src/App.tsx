import { useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Check,
  ChevronDown,
  CircleHelp,
  Copy,
  Gamepad2,
  Headphones,
  Image,
  MessageCircle,
  MonitorPlay,
  Radio,
  Settings2,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  Zap,
} from "lucide-react";

type ModerationMode = "auto" | "manual" | "smart";

const modeDescriptions: Record<ModerationMode, string> = {
  auto: "Validated submissions join the playback queue automatically.",
  manual: "A moderator reviews each submission before it can play.",
  smart: "Configured rules decide which submissions need a human review.",
};

function App() {
  const [mode, setMode] = useState<ModerationMode>("auto");
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState("Studio");

  async function copyShareLink() {
    const shareUrl = window.location.origin + "/share/demo";
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const tabs = ["Studio", "Queue", "Moderators", "Settings"];

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Kotacet home">
          <span className="brand-mark"><AudioLines size={21} strokeWidth={2.6} /></span>
          <span className="brand-name">kotacet</span>
        </a>

        <nav className="main-nav" aria-label="Main navigation">
          {tabs.map((tab) => (
            <button
              className={activeTab === tab ? "nav-link active" : "nav-link"}
              key={tab}
              onClick={() => setActiveTab(tab)}
              type="button"
            >
              {tab}
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          <span className="preview-label"><span className="preview-dot" /> Preview workspace</span>
          <button className="avatar-button" type="button" aria-label="Account menu">
            T <ChevronDown size={14} />
          </button>
        </div>
      </header>

      <main className="page-wrap">
        <section className="intro-row">
          <div>
            <div className="eyebrow"><Gamepad2 size={15} /> YOUR STREAM WORKSPACE</div>
            <h1>Keep your focus<br /><span>on the game.</span></h1>
            <p className="intro-copy">
              A little space for your viewers to send something worth a look.
              No donations, no viewer accounts, no OBS setup.
            </p>
          </div>

          <div className="intro-note">
            <div className="note-icon"><Sparkles size={19} /></div>
            <div>
              <strong>Made for the side monitor</strong>
              <span>Keep Kotacet open in its own browser window while you play.</span>
            </div>
          </div>
        </section>

        <section className="share-strip">
          <div className="share-icon"><MessageCircle size={19} /></div>
          <div className="share-details">
            <span className="field-label">YOUR VIEWER LINK</span>
            <strong>{window.location.host}/share/demo</strong>
          </div>
          <span className="share-caption">Anyone can send. No sign-in required.</span>
          <button className="copy-button" type="button" onClick={copyShareLink}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? "Copied" : "Copy link"}
          </button>
        </section>

        <div className="section-title-row">
          <div>
            <div className="eyebrow">LIVE CONTROL</div>
            <h2>{activeTab === "Studio" ? "Stream desk" : activeTab}</h2>
          </div>
          <span className="demo-tag">INTERFACE PREVIEW</span>
        </div>

        <section className="stat-grid" aria-label="Stream status">
          <article className="stat-card">
            <div className="stat-icon blue"><MessageCircle size={18} /></div>
            <div><span>Waiting in queue</span><strong>0</strong></div>
            <small>Nothing to review</small>
          </article>
          <article className="stat-card">
            <div className="stat-icon yellow"><Zap size={18} /></div>
            <div><span>Approval mode</span><strong className="stat-mode">{mode === "auto" ? "Auto" : mode === "manual" ? "Manual" : "Smart"}</strong></div>
            <small>Change it any time</small>
          </article>
          <article className="stat-card">
            <div className="stat-icon green"><Users size={18} /></div>
            <div><span>Moderators</span><strong>0</strong></div>
            <small>Only you have access</small>
          </article>
          <article className="stat-card">
            <div className="stat-icon coral"><MonitorPlay size={18} /></div>
            <div><span>Overlay</span><strong className="stat-mode">Offline</strong></div>
            <small>Not connected yet</small>
          </article>
        </section>

        <section className="workspace-grid">
          <article className="panel queue-panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">INCOMING MEDIA</div>
                <h3>Playback queue <span className="count-pill">0</span></h3>
              </div>
              <button className="quiet-button" type="button" disabled>
                Queue options <Settings2 size={15} />
              </button>
            </div>

            <div className="queue-empty">
              <div className="empty-illustration">
                <div className="empty-orbit orbit-one" />
                <div className="empty-orbit orbit-two" />
                <div className="empty-screen"><Video size={26} /></div>
                <span className="float-icon float-image"><Image size={16} /></span>
                <span className="float-icon float-audio"><Headphones size={16} /></span>
              </div>
              <h4>Nothing in the queue</h4>
              <p>When viewers send a message or media link, it will show up here.</p>
              <span className="empty-hint"><Radio size={14} /> Waiting for the first submission</span>
            </div>

            <div className="queue-footer">
              <span><ShieldCheck size={15} /> Submissions are checked before playback.</span>
              <button type="button" className="text-button" disabled>Open overlay <ArrowRight size={15} /></button>
            </div>
          </article>

          <aside className="right-column">
            <article className="panel moderation-panel">
              <div className="panel-heading compact">
                <div>
                  <div className="eyebrow">QUEUE BEHAVIOR</div>
                  <h3>Moderation mode</h3>
                </div>
                <span className="setting-mark"><Settings2 size={17} /></span>
              </div>
              <p className="panel-copy">Choose how new submissions enter your queue.</p>

              <div className="mode-list">
                <button
                  type="button"
                  className={mode === "auto" ? "mode-option selected" : "mode-option"}
                  aria-pressed={mode === "auto"}
                  onClick={() => setMode("auto")}
                >
                  <span className="mode-icon auto"><Zap size={17} /></span>
                  <span className="mode-text"><strong>Auto-approve</strong><small>Send valid items straight to queue</small></span>
                  <span className="radio-mark" />
                </button>
                <button
                  type="button"
                  className={mode === "manual" ? "mode-option selected" : "mode-option"}
                  aria-pressed={mode === "manual"}
                  onClick={() => setMode("manual")}
                >
                  <span className="mode-icon manual"><ShieldCheck size={17} /></span>
                  <span className="mode-text"><strong>Manual review</strong><small>Moderator approval required</small></span>
                  <span className="radio-mark" />
                </button>
                <button
                  type="button"
                  className={mode === "smart" ? "mode-option selected" : "mode-option"}
                  aria-pressed={mode === "smart"}
                  onClick={() => setMode("smart")}
                >
                  <span className="mode-icon smart"><Sparkles size={17} /></span>
                  <span className="mode-text"><strong>Smart moderation</strong><small>Review items matching your rules</small></span>
                  <span className="radio-mark" />
                </button>
              </div>
              <p className="mode-description">{modeDescriptions[mode]}</p>
              <span className="local-state-note">Preview only. This choice is not saved yet.</span>
            </article>

            <article className="tip-card">
              <div className="tip-icon"><CircleHelp size={18} /></div>
              <div>
                <strong>Let a moderator take the wheel</strong>
                <p>Invite someone you trust to review the queue while you keep playing.</p>
                <button type="button" className="tip-link" disabled>Moderator access coming next <ArrowRight size={14} /></button>
              </div>
            </article>
          </aside>
        </section>

        <footer className="page-footer">
          <span>kotacet <span className="footer-separator">/</span> Free interaction for livestreams</span>
          <span>Early build <span className="footer-separator">·</span> Built to be self-hosted</span>
        </footer>
      </main>
    </div>
  );
}

export default App;
