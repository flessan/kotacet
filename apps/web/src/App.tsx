import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  AudioLines,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Gamepad2,
  Headphones,
  Link2,
  LogOut,
  Send,
  Plus,
  Radio,
  Shield,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  Zap,
} from "lucide-react";
import { authClient } from "./auth-client";
import { getSocialEmbedUrl, isSupportedScriptEmbed } from "./social-embeds";

type ChannelRole = "owner" | "moderator";
type Channel = {
  id: string;
  slug: string;
  displayName: string;
  role: ChannelRole;
};
type PublicChannel = {
  slug: string;
  displayName: string;
  allowText: boolean;
  allowDirectImages: boolean;
  allowDirectVideos: boolean;
  allowSocialEmbeds: boolean;
  allowTemporaryUploads: boolean;
  maxMessageLength: number;
};
type BlockedItem = {
  id: string;
  type: "term" | "domain" | "url";
  value: string;
  createdAt: string;
};
type PendingInvitation = {
  id: string;
  createdAt: string;
  expiresAt: string;
};
type AuditEvent = {
  id: string;
  action: string;
  actorName: string | null;
  createdAt: string;
  submissionId: string | null;
};
type Member = {
  id: string;
  userId: string;
  name: string;
  email: string;
  image: string | null;
  role: ChannelRole;
  joinedAt: string;
};
type Submission = {
  id: string;
  viewerName: string;
  message: string;
  submittedUrl: string | null;
  provider: string | null;
  mediaType: "text" | "image" | "video" | "social";
  status: "pending_review" | "queued" | "playing";
  moderationReason: string | null;
  createdAt: string;
};
type QueueAction = "approve" | "reject" | "start" | "complete";
type ChannelSettings = {
  moderationMode: "auto" | "manual" | "smart";
  blockedTerms: string[];
  blockedDomains: string[];
  maxQueueLength: number;
  maxMessageLength: number;
  allowText: boolean;
  allowDirectImages: boolean;
  allowDirectVideos: boolean;
  allowSocialEmbeds: boolean;
  allowTemporaryUploads: boolean;
  submissionRetentionHours: number;
  updatedAt: string;
};
type ApiError = { error?: string };

function formatAuditAction(action: string) {
  const labels: Record<string, string> = {
    "settings.updated": "Channel settings changed",
    "invitation.created": "Moderator invitation created",
    "invitation.accepted": "Moderator invitation accepted",
    "invitation.revoked": "Moderator invitation revoked",
    "moderator.removed": "Moderator access removed",
    "approve": "Submission approved",
    "reject": "Submission rejected",
    "start": "Playback started",
    "complete": "Playback completed",
  };
  return labels[action] || action.replace(/[._]/g, " ");
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((payload as ApiError).error || `Request failed (${response.status})`);
  }
  return payload as T;
}

function AuthScreen() {
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [emailConfigLoaded, setEmailConfigLoaded] = useState(false);
  const [canResendVerification, setCanResendVerification] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest<{ emailAuthEnabled: boolean }>("/api/config")
      .then((config) => {
        if (active) setEmailEnabled(config.emailAuthEnabled);
      })
      .catch(() => {
        if (active) setEmailEnabled(false);
      })
      .finally(() => {
        if (active) setEmailConfigLoaded(true);
      });
    return () => { active = false; };
  }, []);

  function changeMode(nextMode: "signin" | "signup" | "forgot") {
    setMode(nextMode);
    setError("");
    setNotice("");
    setCanResendVerification(false);
  }

  async function resendVerification() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await authClient.sendVerificationEmail({
        email: email.trim(),
        callbackURL: window.location.origin,
      });
      if (result.error) {
        setError(result.error.message || "Could not send a verification email.");
      } else {
        setNotice("If this address still needs verification, a new link has been sent.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not contact the email service.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");

    try {
      if (mode === "forgot") {
        const result = await authClient.requestPasswordReset({
          email: email.trim(),
          redirectTo: window.location.origin + "/reset-password",
        });
        if (result.error) {
          setError(result.error.message || "Could not request a password reset.");
        } else {
          setNotice("If an account uses this address, a password reset link has been sent.");
        }
        return;
      }

      const result = mode === "signup"
        ? await authClient.signUp.email({ name: name.trim(), email: email.trim(), password })
        : await authClient.signIn.email({ email: email.trim(), password });

      if (result.error) {
        if (mode === "signin" && emailEnabled && result.error.status === 403) {
          setError("This account needs email verification. A new link can be sent below.");
          setCanResendVerification(true);
        } else {
          setError(result.error.message || "Authentication failed.");
        }
        return;
      }

      if (mode === "signup" && emailEnabled) {
        setMode("signin");
        setPassword("");
        setCanResendVerification(true);
        setNotice("Account created. Check your inbox for a verification link before signing in.");
        return;
      }

      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not contact the authentication server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-aside">
        <a className="brand" href="/">
          <span className="brand-mark"><AudioLines size={21} strokeWidth={2.6} /></span>
          <span className="brand-name">kotacet</span>
        </a>
        <div className="auth-story">
          <div className="eyebrow"><Gamepad2 size={15} /> STREAM INTERACTION, WITHOUT THE PAYWALL</div>
          <h1>Stay in the game.<br /><span>Let chat join in.</span></h1>
          <p>Give viewers a place to send messages and media links. Keep the queue in a separate browser window, with trusted moderators helping out.</p>
          <div className="auth-perks">
            <span><CheckCircle2 size={16} /> No viewer accounts</span>
            <span><CheckCircle2 size={16} /> No donations required</span>
            <span><CheckCircle2 size={16} /> No OBS dependency</span>
          </div>
        </div>
        <div className="auth-aside-foot">Free interaction for livestream communities.</div>
      </div>

      <section className="auth-main">
        <div className="auth-card">
          <div className="mobile-brand">
            <span className="brand-mark"><AudioLines size={20} /></span>
            <span className="brand-name">kotacet</span>
          </div>
          <div className="auth-heading">
            <span className="eyebrow">YOUR STREAM DESK</span>
            <h2>{mode === "signup" ? "Create your space" : mode === "forgot" ? "Reset your password" : "Welcome back"}</h2>
            <p>{mode === "signup" ? "Start with your own channel. You can invite moderators later." : mode === "forgot" ? "We will send a secure reset link if this email belongs to an account." : "Sign in to manage your stream workspace."}</p>
          </div>

          {mode !== "forgot" ? (
            <div className="auth-switch" role="tablist" aria-label="Authentication mode">
              <button type="button" role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "selected" : ""} onClick={() => changeMode("signup")}>Create account</button>
              <button type="button" role="tab" aria-selected={mode === "signin"} className={mode === "signin" ? "selected" : ""} onClick={() => changeMode("signin")}>Sign in</button>
            </div>
          ) : null}

          <form className="auth-form" onSubmit={submit}>
            {mode === "signup" && (
              <label>
                Display name
                <input autoComplete="name" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="How should we call you?" required />
              </label>
            )}
            <label>
              Email address
              <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required />
            </label>
            {mode !== "forgot" && (
              <label>
                Password
                <input type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" required />
              </label>
            )}
            {mode === "signin" && emailEnabled && (
              <button className="auth-forgot" type="button" onClick={() => changeMode("forgot")}>Forgot password?</button>
            )}
            {error && <div className="form-error" role="alert">{error}</div>}
            {notice && <div className="success-banner auth-message" role="status"><CheckCircle2 size={15} />{notice}</div>}
            {mode === "signin" && canResendVerification && (
              <button className="auth-forgot" type="button" disabled={busy} onClick={() => void resendVerification()}>Resend verification email</button>
            )}
            <button className="primary-button full-button" type="submit" disabled={busy || !emailConfigLoaded}>
              {busy ? "Please wait…" : mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : "Sign in"}
              <ArrowRight size={16} />
            </button>
          </form>
          {mode === "forgot" && (
            <button className="auth-back" type="button" onClick={() => changeMode("signin")}>Back to sign in</button>
          )}
          <p className="auth-legal">By continuing, you agree to use Kotacet responsibly and keep moderator invitation links private.</p>
        </div>
      </section>
    </main>
  );
}


function PasswordResetScreen() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token");
  const invalid = params.has("error");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) {
      setError("This reset link is invalid or has expired. Request a new one from the sign-in screen.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const result = await authClient.resetPassword({ newPassword: password, token });
      if (result.error) {
        setError(result.error.message || "This reset link is invalid or has expired.");
      } else {
        setComplete(true);
        window.history.replaceState({}, "", "/reset-password");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reset the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-aside">
        <a className="brand" href="/">
          <span className="brand-mark"><AudioLines size={21} strokeWidth={2.6} /></span>
          <span className="brand-name">kotacet</span>
        </a>
        <div className="auth-story">
          <div className="eyebrow"><ShieldCheck size={15} /> ACCOUNT SECURITY</div>
          <h1>A fresh start.<br /><span>A safer account.</span></h1>
          <p>Choose a new password for your Kotacet stream workspace.</p>
        </div>
        <div className="auth-aside-foot">Free interaction for livestream communities.</div>
      </div>
      <section className="auth-main">
        <div className="auth-card">
          <div className="mobile-brand">
            <span className="brand-mark"><AudioLines size={20} /></span>
            <span className="brand-name">kotacet</span>
          </div>
          {complete ? (
            <>
              <div className="auth-heading">
                <span className="eyebrow">PASSWORD UPDATED</span>
                <h2>You are all set</h2>
                <p>Your password has been changed. Sign in with the new password to continue.</p>
              </div>
              <a className="primary-button full-button" href="/">Back to sign in <ArrowRight size={16} /></a>
            </>
          ) : !token || invalid ? (
            <>
              <div className="auth-heading">
                <span className="eyebrow">RESET LINK UNAVAILABLE</span>
                <h2>Request a new link</h2>
                <p>This password reset link is invalid or has expired.</p>
              </div>
              <a className="primary-button full-button" href="/">Return to sign in <ArrowRight size={16} /></a>
            </>
          ) : (
            <>
              <div className="auth-heading">
                <span className="eyebrow">ACCOUNT SECURITY</span>
                <h2>Choose a new password</h2>
                <p>Use at least eight characters. Your other active sessions will be signed out.</p>
              </div>
              <form className="auth-form" onSubmit={submit}>
                <label>
                  New password
                  <input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} required />
                </label>
                <label>
                  Confirm new password
                  <input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required />
                </label>
                {error && <div className="form-error" role="alert">{error}</div>}
                <button className="primary-button full-button" type="submit" disabled={busy}>
                  {busy ? "Updating…" : "Update password"} <ArrowRight size={16} />
                </button>
              </form>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

function SharePage({ slug }: { slug: string }) {
  const [channel, setChannel] = useState<PublicChannel | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [viewerName, setViewerName] = useState("");
  const [message, setMessage] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest<{ channel: PublicChannel }>(`/api/channels/${encodeURIComponent(slug)}`)
      .then((result) => { if (active) setChannel(result.channel); })
      .catch((cause) => {
        if (active) setLoadError(cause instanceof Error ? cause.message : "Could not load this channel.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug]);

  const canSendMedia = Boolean(
    channel?.allowDirectImages || channel?.allowDirectVideos || channel?.allowSocialEmbeds || channel?.allowTemporaryUploads,
  );

  const uploadAccept = [
    channel?.allowDirectImages ? "image/jpeg,image/png,image/gif,image/webp,image/avif" : "",
    channel?.allowDirectVideos ? "video/mp4,video/webm,video/ogg,video/quicktime" : "",
  ].filter(Boolean).join(",");

  async function uploadFile(file: File | null) {
    if (!channel || !file) return;
    setUploadBusy(true);
    setError("");
    setNotice("");
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(
        `/api/channels/${encodeURIComponent(slug)}/uploads`,
        { method: "POST", credentials: "include", body: form },
      );
      const payload = await response.json().catch(() => ({})) as {
        url?: string;
        error?: string;
        expiresInHours?: number;
      };
      if (!response.ok || !payload.url) {
        throw new Error(payload.error || `Upload failed (${response.status}).`);
      }
      setUrl(payload.url);
      setNotice(`File uploaded to Uguu. It expires after about ${payload.expiresInHours ?? 3} hours. Press “Send to stream” to submit it.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload this file.");
    } finally {
      setUploadBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!channel) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest<{ submission: { status: string } }>(
        `/api/channels/${encodeURIComponent(slug)}/submissions`,
        {
          method: "POST",
          body: JSON.stringify({
            viewerName: viewerName.trim(),
            message: message.trim(),
            ...(url.trim() ? { url: url.trim() } : {}),
          }),
        },
      );
      setNotice(
        result.submission.status === "queued"
          ? "Sent. Your submission is in the stream queue."
          : "Sent. Your submission is waiting for moderator review.",
      );
      setMessage("");
      setUrl("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send your submission.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="share-page">
      <div className="share-frame">
        <header className="share-topbar">
          <a className="brand" href="/">
            <span className="brand-mark"><AudioLines size={20} strokeWidth={2.6} /></span>
            <span className="brand-name">kotacet</span>
          </a>
          <span className="share-top-note">VIEWER SUBMISSION</span>
        </header>
        {loading ? (
          <div className="share-state"><span className="loading-mark"><AudioLines size={22} /></span><p>Opening the channel…</p></div>
        ) : !channel ? (
          <section className="share-state share-state-error">
            <div className="share-state-icon"><Radio size={22} /></div>
            <h1>Channel unavailable</h1>
            <p>{loadError || "This viewer link may be invalid or no longer active."}</p>
            <a className="quiet-button" href="/">Go to Kotacet <ArrowRight size={15} /></a>
          </section>
        ) : (
          <section className="share-content">
            <div className="share-intro">
              <span className="eyebrow"><Radio size={14} /> SENDING TO</span>
              <h1>{channel.displayName}</h1>
              <p>Send a message or share something for the stream. No viewer account, no donation, no fuss.</p>
              <div className="share-promises">
                <span><CheckCircle2 size={15} /> Free to send</span>
                <span><CheckCircle2 size={15} /> No account needed</span>
              </div>
            </div>
            <form className="share-form panel" onSubmit={submit}>
              <div className="share-form-heading">
                <div><span className="eyebrow">YOUR SUBMISSION</span><h2>What should they see?</h2></div>
                <span className="share-form-mark"><Send size={17} /></span>
              </div>
              <label>
                Your name
                <input value={viewerName} onChange={(event) => setViewerName(event.target.value)} maxLength={32} autoComplete="nickname" placeholder="Choose a display name" required />
              </label>
              {channel.allowText && (
                <label>
                  Message <span className="optional-label">OPTIONAL</span>
                  <textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={channel.maxMessageLength} rows={4} placeholder="Say something to the streamer…" />
                  <span className="share-counter">{message.length}/{channel.maxMessageLength}</span>
                </label>
              )}
              {canSendMedia && (
                <label>
                  Media link <span className="optional-label">OPTIONAL</span>
                  <div className="share-url-input"><Link2 size={17} /><input type="url" value={url} onChange={(event) => setUrl(event.target.value)} maxLength={2048} placeholder="https://…" /></div>
                  <span className="share-help">Direct image/video links or YouTube, TikTok, Instagram, X, and Twitch links. HTTPS only.</span>
                </label>
              )}
              {channel.allowTemporaryUploads && uploadAccept && (
                <label className="share-upload-field">
                  Upload from this device <span className="optional-label">OPTIONAL</span>
                  <input
                    type="file"
                    accept={uploadAccept}
                    disabled={uploadBusy || busy}
                    onChange={(event) => {
                      const selected = event.target.files?.[0] ?? null;
                      void uploadFile(selected);
                      event.target.value = "";
                    }}
                  />
                  <span className="share-help">Up to 25 MiB. Uguu hosts the file for 3 hours, then removes it. Uguu records the filename, file hash, and upload request IP (the Kotacet server's address) until expiry. Uploaded files are not stored by Kotacet.</span>
                  {uploadBusy && <span className="share-upload-progress">Uploading to temporary storage…</span>}
                </label>
              )}
              {!channel.allowText && !canSendMedia && (
                <div className="share-unavailable">This channel is not accepting submissions right now.</div>
              )}
              {error && <div className="form-error" role="alert">{error}</div>}
              {notice && <div className="share-success" role="status"><CheckCircle2 size={17} />{notice}</div>}
              <button className="primary-button full-button" type="submit" disabled={busy || uploadBusy || !viewerName.trim() || (!message.trim() && !url.trim()) || (!channel.allowText && !canSendMedia)}>
                {busy ? "Sending…" : "Send to stream"} <ArrowRight size={16} />
              </button>
              <p className="share-privacy">Use public links only. Kotacet stores the link and message, not the media file itself.</p>
            </form>
          </section>
        )}
        <footer className="share-footer">
          <span>Powered by <strong>kotacet</strong></span>
          <span>Free interaction for livestreams</span>
        </footer>
      </div>
    </main>
  );
}


type OverlayItem = {
  id: string;
  viewerName: string;
  message: string;
  submittedUrl: string | null;
  provider: string | null;
  mediaType: "text" | "image" | "video" | "social";
  status: "playing";
  startedAt: string | null;
};

function connectChannelRealtime(
  slug: string,
  onEvent: (event: { type: string }) => void,
) {
  let active = true;
  let socket: WebSocket | null = null;
  let reconnectTimer: number | undefined;
  let reconnectDelay = 1000;

  function connect() {
    if (!active) return;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = protocol + "//" + window.location.host + "/api/realtime/" + encodeURIComponent(slug);

    try {
      socket = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }

    socket.addEventListener("open", () => { reconnectDelay = 1000; });
    socket.addEventListener("message", (message) => {
      try {
        const event = JSON.parse(String(message.data)) as { type?: unknown };
        if (event.type === "connected" || event.type === "queue.updated" || event.type === "settings.updated") {
          onEvent({ type: String(event.type) });
        }
      } catch {
        // Ignore malformed messages without dropping the subscription.
      }
    });
    socket.addEventListener("close", scheduleReconnect);
    socket.addEventListener("error", () => socket?.close());
  }

  function scheduleReconnect() {
    if (!active || reconnectTimer !== undefined) return;
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = undefined;
      connect();
    }, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 15_000);
  }

  connect();
  return () => {
    active = false;
    if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
    socket?.close(1000, "Page closed");
    socket = null;
  };
}


type ScriptEmbedProvider = "instagram" | "x";

function OfficialSocialEmbed({ provider, url }: { provider: ScriptEmbedProvider; url: string }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    root.replaceChildren();
    const quote = document.createElement("blockquote");
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.textContent = provider === "x" ? "View this post on X" : "View this post on Instagram";

    if (provider === "instagram") {
      quote.className = "instagram-media";
      quote.setAttribute("data-instgrm-permalink", url);
      quote.setAttribute("data-instgrm-version", "14");
    } else {
      quote.className = "twitter-tweet";
      quote.setAttribute("data-dnt", "true");
    }
    quote.appendChild(anchor);
    root.appendChild(quote);

    const scriptUrl = provider === "x"
      ? "https://platform.x.com/widgets.js"
      : "https://www.instagram.com/embed.js";
    const scriptSelector = 'script[data-kotacet-embed="' + provider + '"]';
    let script = document.querySelector<HTMLScriptElement>(scriptSelector);
    const created = !script;
    if (!script) {
      script = document.createElement("script");
      script.async = true;
      script.src = scriptUrl;
      script.dataset.kotacetEmbed = provider;
    }

    let active = true;
    const processEmbed = () => {
      if (!active) return;
      const embedWindow = window as Window & {
        twttr?: { widgets?: { load?: (root?: Element) => void } };
        instgrm?: { Embeds?: { process?: () => void } };
      };
      if (provider === "x") embedWindow.twttr?.widgets?.load?.(root);
      else embedWindow.instgrm?.Embeds?.process?.();
    };
    const onScriptLoad = () => {
      if (script) script.dataset.loaded = "true";
      processEmbed();
    };

    if (created && script) {
      script.addEventListener("load", onScriptLoad, { once: true });
      document.head.appendChild(script);
    } else if (script?.dataset.loaded === "true") {
      processEmbed();
    } else if (script) {
      script.addEventListener("load", onScriptLoad, { once: true });
    }

    return () => {
      active = false;
      script?.removeEventListener("load", onScriptLoad);
      root.replaceChildren();
    };
  }, [provider, url]);

  return <div className="overlay-script-embed" ref={rootRef} />;
}

function OverlayPage({ slug }: { slug: string }) {
  const [channel, setChannel] = useState<{ slug: string; displayName: string } | null>(null);
  const [item, setItem] = useState<OverlayItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [playbackNotice, setPlaybackNotice] = useState("");
  const spokenItemId = useRef("");
  const currentItemId = useRef("");

  useEffect(() => {
    let active = true;
    let pending = false;

    async function refresh() {
      if (pending || !slug) return;
      pending = true;
      try {
        const result = await apiRequest<{
          channel: { slug: string; displayName: string };
          item: OverlayItem | null;
        }>("/api/channels/" + encodeURIComponent(slug) + "/now-playing");
        if (!active) return;
        setChannel(result.channel);
        const nextId = result.item?.id || "";
        if (currentItemId.current !== nextId) {
          currentItemId.current = nextId;
          setPlaybackNotice("");
        }
        setItem(result.item);
        setLoadError("");
        setLoading(false);
      } catch (cause) {
        if (!active) return;
        setLoadError(cause instanceof Error ? cause.message : "Could not load overlay data.");
        setLoading(false);
      } finally {
        pending = false;
      }
    }

    void refresh();
    const disconnect = connectChannelRealtime(slug, () => { void refresh(); });
    const fallback = window.setInterval(() => { void refresh(); }, 30_000);
    return () => {
      active = false;
      disconnect();
      window.clearInterval(fallback);
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, [slug]);

  async function completePlayback(itemId: string) {
    try {
      await apiRequest(
        "/api/channels/" + encodeURIComponent(slug) + "/submissions/" + encodeURIComponent(itemId),
        { method: "PATCH", body: JSON.stringify({ action: "complete" }) },
      );
      setPlaybackNotice("Playback finished.");
    } catch {
      setPlaybackNotice("Playback ended. Mark it done in Studio to clear the current item.");
    }
  }

  useEffect(() => {
    if (!item || !item.message || item.mediaType !== "text" || spokenItemId.current === item.id) {
      return;
    }

    spokenItemId.current = item.id;
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      setPlaybackNotice("Text-to-speech is unavailable in this browser. Mark the item done in Studio.");
      return;
    }

    const utterance = new SpeechSynthesisUtterance(item.message);
    utterance.onend = () => { void completePlayback(item.id); };
    utterance.onerror = () => setPlaybackNotice("Speech could not be played. Mark the item done in Studio.");
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);

    return () => window.speechSynthesis.cancel();
  }, [item?.id, item?.message, item?.mediaType]);

  const embedUrl = item ? getSocialEmbedUrl(item.provider, item.submittedUrl, window.location.hostname) : null;

  return (
    <main className="overlay-page">
      <div className="overlay-frame">
        <header className="overlay-header">
          <a className="brand" href="/">
            <span className="brand-mark"><AudioLines size={20} strokeWidth={2.6} /></span>
            <span className="brand-name">kotacet</span>
          </a>
          <span className="overlay-tag"><span className="overlay-dot" /> STREAM OVERLAY</span>
        </header>

        {loading ? (
          <section className="overlay-state"><AudioLines size={28} /><p>Connecting to the stream desk…</p></section>
        ) : loadError ? (
          <section className="overlay-state">
            <Radio size={28} />
            <h1>Overlay unavailable</h1>
            <p>{loadError}</p>
          </section>
        ) : !item ? (
          <section className="overlay-empty">
            <div className="overlay-empty-icon"><Radio size={27} /></div>
            <span className="eyebrow">STREAM DESK</span>
            <h1>{channel?.displayName || "Kotacet"}</h1>
            <p>Waiting for the next viewer submission.</p>
            <span className="overlay-hint">This page updates automatically while it stays open.</span>
          </section>
        ) : (
          <section className="overlay-stage">
            <div className="overlay-item-head">
              <div><span className="eyebrow">NOW PLAYING</span><h1>{channel?.displayName}</h1></div>
              <span className="overlay-tag"><span className="overlay-dot" /> LIVE ITEM</span>
            </div>
            <div className="overlay-viewer"><strong>{item.viewerName}</strong><span>{item.mediaType}</span></div>
            {item.message && <p className="overlay-message">{item.message}</p>}
            {item.mediaType === "image" && item.submittedUrl && (
              <div className="overlay-media-wrap">
                <img className="overlay-image" src={item.submittedUrl} alt="Viewer shared media" />
              </div>
            )}
            {item.mediaType === "video" && item.submittedUrl && (
              <div className="overlay-media-wrap">
                <video
                  className="overlay-video"
                  src={item.submittedUrl}
                  controls
                  playsInline
                  onEnded={() => { void completePlayback(item.id); }}
                  onError={() => setPlaybackNotice("This video could not be loaded. Check the source link in Studio.")}
                />
              </div>
            )}
            {item.mediaType === "social" && item.submittedUrl && (
              isSupportedScriptEmbed(item.provider, item.submittedUrl) ? (
                <OfficialSocialEmbed provider={item.provider} url={item.submittedUrl} />
              ) : embedUrl ? (
                <div className="overlay-embed-wrap">
                  <iframe
                    src={embedUrl}
                    title={"Embedded " + (item.provider || "social") + " media"}
                    loading="eager"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                    allowFullScreen
                    sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                  />
                </div>
              ) : (
                <a className="overlay-source-link" href={item.submittedUrl} target="_blank" rel="noopener noreferrer">
                  <Link2 size={18} />
                  <span>Open on {item.provider || "source platform"}</span>
                  <ExternalLink size={15} />
                </a>
              )
            )}
            {playbackNotice && <p className="overlay-notice" role="status">{playbackNotice}</p>}
            <footer className="overlay-foot">
              <span>Text-to-speech uses this browser's built-in voice.</span>
              <span>Finish or skip items from Studio.</span>
            </footer>
          </section>
        )}

        <footer className="overlay-footer">
          <span>Powered by <strong>kotacet</strong></span>
          <span>Separate browser window · No OBS required to view</span>
        </footer>
      </div>
    </main>
  );
}


function WorkspaceApp() {
  const sessionQuery = authClient.useSession();
  const currentUser = sessionQuery.data?.user;
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState("");
  const [channelName, setChannelName] = useState("");
  const [channelSlug, setChannelSlug] = useState("");
  const [creatingChannel, setCreatingChannel] = useState(false);
  const [channelError, setChannelError] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [pendingInvitations, setPendingInvitations] = useState<PendingInvitation[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [revokingInvitationId, setRevokingInvitationId] = useState("");
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState("");
  const [queueItems, setQueueItems] = useState<Submission[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [queueError, setQueueError] = useState("");
  const [queueActionId, setQueueActionId] = useState("");
  const [channelSettings, setChannelSettings] = useState<ChannelSettings | null>(null);
  const [blockedItems, setBlockedItems] = useState<BlockedItem[]>([]);
  const [blockedItemType, setBlockedItemType] = useState<BlockedItem["type"]>("term");
  const [blockedItemValue, setBlockedItemValue] = useState("");
  const [loadingBlockedItems, setLoadingBlockedItems] = useState(false);
  const [savingBlockedItem, setSavingBlockedItem] = useState(false);
  const [removingBlockedItemId, setRemovingBlockedItemId] = useState("");
  const [blockedItemsError, setBlockedItemsError] = useState("");
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [inviteExpiry, setInviteExpiry] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [acceptingInvite, setAcceptingInvite] = useState(false);
  const [inviteNotice, setInviteNotice] = useState("");
  const [activeTab, setActiveTab] = useState<"overview" | "queue" | "team" | "settings">("overview");
  const [copyState, setCopyState] = useState(false);

  const inviteToken = useMemo(
    () => new URLSearchParams(window.location.search).get("invite") || "",
    [],
  );
  const selectedChannel = channels.find((channel) => channel.slug === selectedSlug) || null;

  async function refreshChannels(preferredSlug?: string) {
    setLoadingChannels(true);
    try {
      const result = await apiRequest<{ channels: Channel[] }>("/api/me");
      setChannels(result.channels);
      const next = preferredSlug || selectedSlug;
      if (next && result.channels.some((channel) => channel.slug === next)) {
        setSelectedSlug(next);
      } else if (!selectedSlug && result.channels.length > 0) {
        setSelectedSlug(result.channels[0].slug);
      } else if (selectedSlug && !result.channels.some((channel) => channel.slug === selectedSlug)) {
        setSelectedSlug(result.channels[0]?.slug || "");
      }
    } catch (cause) {
      setChannelError(cause instanceof Error ? cause.message : "Could not load channels.");
    } finally {
      setLoadingChannels(false);
    }
  }

  async function refreshMembers(slug: string) {
    setLoadingMembers(true);
    try {
      const result = await apiRequest<{ members: Member[]; pendingInvitations: PendingInvitation[] }>(`/api/channels/${encodeURIComponent(slug)}/members`);
      setMembers(result.members);
      setPendingInvitations(result.pendingInvitations);
    } catch (cause) {
      setInviteError(cause instanceof Error ? cause.message : "Could not load channel members.");
      setMembers([]);
      setPendingInvitations([]);
    } finally {
      setLoadingMembers(false);
    }
  }


  async function refreshAudit(slug: string) {
    setLoadingAudit(true);
    setAuditError("");
    try {
      const result = await apiRequest<{ events: AuditEvent[] }>(
        "/api/channels/" + encodeURIComponent(slug) + "/audit",
      );
      setAuditEvents(result.events);
    } catch (cause) {
      setAuditError(cause instanceof Error ? cause.message : "Could not load the audit log.");
      setAuditEvents([]);
    } finally {
      setLoadingAudit(false);
    }
  }

  useEffect(() => {
    if (currentUser) void refreshChannels();
  }, [currentUser?.id]);

  useEffect(() => {
    if (!selectedSlug || !currentUser || activeTab !== "team") return;
    void refreshMembers(selectedSlug);
    void refreshAudit(selectedSlug);
  }, [selectedSlug, currentUser?.id, activeTab]);

  async function refreshChannelSettings(slug: string) {
    setLoadingSettings(true);
    setSettingsError("");
    try {
      const result = await apiRequest<{ settings: ChannelSettings }>(
        `/api/channels/${encodeURIComponent(slug)}/settings`,
      );
      setChannelSettings(result.settings);
    } catch (cause) {
      setSettingsError(cause instanceof Error ? cause.message : "Could not load channel settings.");
      setChannelSettings(null);
    } finally {
      setLoadingSettings(false);
    }
  }


  async function refreshBlockedItems(slug: string) {
    setLoadingBlockedItems(true);
    setBlockedItemsError("");
    try {
      const result = await apiRequest<{ items: BlockedItem[] }>(
        "/api/channels/" + encodeURIComponent(slug) + "/blocked-items",
      );
      setBlockedItems(result.items);
    } catch (cause) {
      setBlockedItemsError(cause instanceof Error ? cause.message : "Could not load the blocklist.");
      setBlockedItems([]);
    } finally {
      setLoadingBlockedItems(false);
    }
  }

  async function addBlockedItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedChannel || selectedChannel.role !== "owner" || !blockedItemValue.trim()) return;

    setSavingBlockedItem(true);
    setBlockedItemsError("");
    try {
      await apiRequest(
        "/api/channels/" + encodeURIComponent(selectedChannel.slug) + "/blocked-items",
        {
          method: "POST",
          body: JSON.stringify({ type: blockedItemType, value: blockedItemValue.trim() }),
        },
      );
      setBlockedItemValue("");
      await refreshBlockedItems(selectedChannel.slug);
      await refreshAudit(selectedChannel.slug);
    } catch (cause) {
      setBlockedItemsError(cause instanceof Error ? cause.message : "Could not add this blocklist item.");
    } finally {
      setSavingBlockedItem(false);
    }
  }

  async function removeBlockedItem(item: BlockedItem) {
    if (!selectedChannel || selectedChannel.role !== "owner") return;
    setRemovingBlockedItemId(item.id);
    setBlockedItemsError("");
    try {
      await apiRequest(
        "/api/channels/" + encodeURIComponent(selectedChannel.slug) + "/blocked-items/" + encodeURIComponent(item.id),
        { method: "DELETE" },
      );
      await refreshBlockedItems(selectedChannel.slug);
      await refreshAudit(selectedChannel.slug);
    } catch (cause) {
      setBlockedItemsError(cause instanceof Error ? cause.message : "Could not remove this blocklist item.");
    } finally {
      setRemovingBlockedItemId("");
    }
  }

  async function saveChannelSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedChannel || selectedChannel.role !== "owner" || !channelSettings) return;

    setSavingSettings(true);
    setSettingsError("");
    setSettingsSaved(false);
    try {
      const {
        moderationMode,
        maxQueueLength,
        maxMessageLength,
        allowText,
        allowDirectImages,
        allowDirectVideos,
        allowSocialEmbeds,
        allowTemporaryUploads,
        blockedTerms,
        blockedDomains,
        submissionRetentionHours,
      } = channelSettings;
      const result = await apiRequest<{ settings: ChannelSettings }>(
        `/api/channels/${encodeURIComponent(selectedChannel.slug)}/settings`,
        {
          method: "PATCH",
          body: JSON.stringify({
            moderationMode,
            maxQueueLength,
            maxMessageLength,
            allowText,
            allowDirectImages,
            allowDirectVideos,
            allowSocialEmbeds,
            allowTemporaryUploads,
            blockedTerms,
            blockedDomains,
            submissionRetentionHours,
          }),
        },
      );
      setChannelSettings(result.settings);
      setSettingsSaved(true);
    } catch (cause) {
      setSettingsError(cause instanceof Error ? cause.message : "Could not save channel settings.");
    } finally {
      setSavingSettings(false);
    }
  }

  function updateSettings<K extends keyof ChannelSettings>(key: K, value: ChannelSettings[K]) {
    setChannelSettings((current) => current ? { ...current, [key]: value } : current);
    setSettingsSaved(false);
  }

  async function refreshQueue(slug: string) {
    setLoadingQueue(true);
    setQueueError("");
    try {
      const result = await apiRequest<{ items: Submission[] }>(
        `/api/channels/${encodeURIComponent(slug)}/submissions`,
      );
      setQueueItems(result.items);
    } catch (cause) {
      setQueueError(cause instanceof Error ? cause.message : "Could not load the queue.");
      setQueueItems([]);
    } finally {
      setLoadingQueue(false);
    }
  }

  useEffect(() => {
    if (selectedSlug && currentUser) {
      void refreshMembers(selectedSlug);
      void refreshQueue(selectedSlug);
      void refreshChannelSettings(selectedSlug);
      void refreshBlockedItems(selectedSlug);
    } else {
      setQueueItems([]);
      setChannelSettings(null);
      setBlockedItems([]);
    }
  }, [selectedSlug, currentUser?.id]);


  useEffect(() => {
    if (!selectedSlug || !currentUser || (activeTab !== "queue" && activeTab !== "settings")) return;

    let refreshing = false;
    const refreshActivePanel = () => {
      if (refreshing) return;
      refreshing = true;
      const task = activeTab === "queue"
        ? refreshQueue(selectedSlug)
        : refreshChannelSettings(selectedSlug);
      if (activeTab === "settings") void refreshBlockedItems(selectedSlug);
      void task.finally(() => { refreshing = false; });
    };

    const disconnect = connectChannelRealtime(selectedSlug, (event) => {
      if (event.type === "queue.updated" && activeTab === "queue") refreshActivePanel();
      if (event.type === "settings.updated" && activeTab === "settings") refreshActivePanel();
    });
    const fallback = window.setInterval(refreshActivePanel, 30_000);

    return () => {
      disconnect();
      window.clearInterval(fallback);
    };
  }, [selectedSlug, currentUser?.id, activeTab]);

  async function runQueueAction(item: Submission, action: QueueAction) {
    if (!selectedChannel) return;
    setQueueActionId(item.id);
    setQueueError("");
    try {
      await apiRequest(
        `/api/channels/${encodeURIComponent(selectedChannel.slug)}/submissions/${encodeURIComponent(item.id)}`,
        { method: "PATCH", body: JSON.stringify({ action }) },
      );
      await refreshQueue(selectedChannel.slug);
    } catch (cause) {
      setQueueError(cause instanceof Error ? cause.message : "Could not update this submission.");
      await refreshQueue(selectedChannel.slug);
    } finally {
      setQueueActionId("");
    }
  }

  async function createChannel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreatingChannel(true);
    setChannelError("");
    try {
      const result = await apiRequest<{ channel: Channel }>("/api/channels", {
        method: "POST",
        body: JSON.stringify({ slug: channelSlug, displayName: channelName }),
      });
      setChannelName("");
      setChannelSlug("");
      await refreshChannels(result.channel.slug);
    } catch (cause) {
      setChannelError(cause instanceof Error ? cause.message : "Could not create channel.");
    } finally {
      setCreatingChannel(false);
    }
  }

  async function createInvitation() {
    if (!selectedChannel) return;
    setInviteError("");
    setInviteUrl("");
    try {
      const result = await apiRequest<{ invitationUrl: string; expiresAt: string }>(
        `/api/channels/${encodeURIComponent(selectedChannel.slug)}/invitations`,
        { method: "POST", body: JSON.stringify({}) },
      );
      setInviteUrl(result.invitationUrl);
      setInviteExpiry(result.expiresAt);
      await refreshMembers(selectedChannel.slug);
      await refreshAudit(selectedChannel.slug);
    } catch (cause) {
      setInviteError(cause instanceof Error ? cause.message : "Could not create invitation.");
    }
  }


  async function revokeInvitation(invitation: PendingInvitation) {
    if (!selectedChannel || selectedChannel.role !== "owner") return;
    const confirmed = window.confirm("Revoke this unused invitation link?");
    if (!confirmed) return;

    setRevokingInvitationId(invitation.id);
    setInviteError("");
    try {
      await apiRequest(
        "/api/channels/" + encodeURIComponent(selectedChannel.slug) + "/invitations/" + encodeURIComponent(invitation.id),
        { method: "DELETE" },
      );
      await refreshMembers(selectedChannel.slug);
      await refreshAudit(selectedChannel.slug);
    } catch (cause) {
      setInviteError(cause instanceof Error ? cause.message : "Could not revoke invitation.");
    } finally {
      setRevokingInvitationId("");
    }
  }

  async function acceptInvitation() {
    setAcceptingInvite(true);
    setInviteError("");
    try {
      const result = await apiRequest<{ channel?: { slug: string; displayName: string } }>(
        "/api/invitations/accept",
        { method: "POST", body: JSON.stringify({ token: inviteToken }) },
      );
      setInviteNotice(`You joined ${result.channel?.displayName || "the channel"} as a moderator.`);
      window.history.replaceState({}, "", window.location.pathname);
      await refreshChannels(result.channel?.slug);
    } catch (cause) {
      setInviteError(cause instanceof Error ? cause.message : "Could not accept invitation.");
    } finally {
      setAcceptingInvite(false);
    }
  }

  async function removeMember(member: Member) {
    if (!selectedChannel || member.role === "owner") return;
    const confirmed = window.confirm(`Remove ${member.name} from this channel?`);
    if (!confirmed) return;
    setInviteError("");
    try {
      await apiRequest(
        `/api/channels/${encodeURIComponent(selectedChannel.slug)}/members/${encodeURIComponent(member.id)}`,
        { method: "DELETE" },
      );
      await refreshMembers(selectedChannel.slug);
      await refreshAudit(selectedChannel.slug);
    } catch (cause) {
      setInviteError(cause instanceof Error ? cause.message : "Could not remove moderator.");
    }
  }

  async function copyInvitation() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopyState(true);
      window.setTimeout(() => setCopyState(false), 1600);
    } catch {
      setInviteError("Clipboard access was blocked. Select and copy the invitation link manually.");
    }
  }

  async function signOut() {
    await authClient.signOut();
    window.location.href = "/";
  }

  if (sessionQuery.isPending) {
    return <div className="loading-screen"><div className="loading-mark"><AudioLines size={22} /></div><span>Opening your stream desk…</span></div>;
  }

  if (!currentUser) return <AuthScreen />;

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Kotacet home">
          <span className="brand-mark"><AudioLines size={21} strokeWidth={2.6} /></span>
          <span className="brand-name">kotacet</span>
        </a>
        <nav className="main-nav" aria-label="Workspace navigation">
          <button className={activeTab === "overview" ? "nav-link active" : "nav-link"} onClick={() => setActiveTab("overview")} type="button">Overview</button>
          <button className={activeTab === "queue" ? "nav-link active" : "nav-link"} onClick={() => { setActiveTab("queue"); if (selectedChannel) void refreshQueue(selectedChannel.slug); }} type="button">Queue</button>
          <button className={activeTab === "team" ? "nav-link active" : "nav-link"} onClick={() => setActiveTab("team")} type="button">Team</button>
          <button className={activeTab === "settings" ? "nav-link active" : "nav-link"} onClick={() => { setActiveTab("settings"); if (selectedChannel) { void refreshChannelSettings(selectedChannel.slug); void refreshBlockedItems(selectedChannel.slug); } }} type="button">Settings</button>
        </nav>
        <div className="topbar-right">
          <span className="preview-label"><span className="preview-dot" /> Workspace</span>
          <div className="user-menu">
            <span className="user-avatar">{currentUser.name?.slice(0, 1).toUpperCase() || "U"}</span>
            <span className="user-name">{currentUser.name}</span>
            <button className="icon-button" type="button" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={16} /></button>
          </div>
        </div>
      </header>

      <main className="page-wrap">
        <section className="dashboard-heading">
          <div>
            <div className="eyebrow"><Gamepad2 size={15} /> YOUR STREAM WORKSPACE</div>
            <h1>Keep your focus<br /><span>on the game.</span></h1>
            <p className="intro-copy">A little space for your viewers to send something worth a look. No donations, no viewer accounts, no OBS setup.</p>
          </div>
          <div className="heading-note">
            <div className="note-icon"><Sparkles size={19} /></div>
            <div><strong>Made for the side monitor</strong><span>Keep Kotacet open in its own browser window while you play.</span></div>
          </div>
        </section>

        {inviteToken && (
          <section className="invite-banner">
            <div className="invite-banner-icon"><ShieldCheck size={20} /></div>
            <div className="invite-banner-copy">
              <strong>You've been invited to moderate a channel</strong>
              <span>Accepting this invitation gives your account moderator access to one stream.</span>
            </div>
            <button className="primary-button" type="button" onClick={acceptInvitation} disabled={acceptingInvite}>
              {acceptingInvite ? "Joining…" : "Accept invitation"} <ArrowRight size={15} />
            </button>
          </section>
        )}
        {inviteNotice && <div className="success-banner"><CheckCircle2 size={17} />{inviteNotice}</div>}

        <div className="section-title-row">
          <div>
            <div className="eyebrow">CHANNEL MANAGEMENT</div>
            <h2>{activeTab === "overview" ? "Your channels" : activeTab === "queue" ? "Submission queue" : activeTab === "team" ? "Team & moderators" : "Channel settings"}</h2>
          </div>
          <span className="demo-tag">EARLY ACCESS</span>
        </div>

        {channelError && <div className="form-error page-error" role="alert">{channelError}</div>}
        {inviteError && <div className="form-error page-error" role="alert">{inviteError}</div>}

        <section className="channel-layout">
          <aside className="channel-sidebar panel">
            <div className="panel-heading">
              <div><div className="eyebrow">YOUR CHANNELS</div><h3>Spaces <span className="count-pill">{channels.length}</span></h3></div>
            </div>
            <div className="channel-list">
              {loadingChannels ? <p className="muted-empty">Loading channels…</p> : channels.length === 0 ? (
                <div className="muted-empty">You haven't created a channel yet.</div>
              ) : channels.map((channel) => (
                <button key={channel.id} type="button" className={selectedSlug === channel.slug ? "channel-choice active" : "channel-choice"} onClick={() => setSelectedSlug(channel.slug)}>
                  <span className="channel-choice-mark"><Radio size={16} /></span>
                  <span className="channel-choice-text"><strong>{channel.displayName}</strong><small>/{channel.slug}</small></span>
                  {channel.role === "owner" ? <span className="role-mini">Owner</span> : <span className="role-mini">Mod</span>}
                </button>
              ))}
            </div>
            <div className="create-channel">
              <div className="eyebrow">NEW SPACE</div>
              <form onSubmit={createChannel}>
                <label>Channel name<input value={channelName} onChange={(event) => setChannelName(event.target.value)} placeholder="My stream" maxLength={80} required /></label>
                <label>Public URL slug<div className="slug-input"><span>/</span><input value={channelSlug} onChange={(event) => setChannelSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} placeholder="my-stream" minLength={3} maxLength={48} pattern="[a-z0-9]+(-[a-z0-9]+)*" required /></div></label>
                <button className="primary-button full-button" type="submit" disabled={creatingChannel || !channelName.trim() || channelSlug.length < 3}>
                  <Plus size={16} /> {creatingChannel ? "Creating…" : "Create channel"}
                </button>
              </form>
            </div>
          </aside>

          <section className="channel-content">
            {!selectedChannel ? (
              <div className="panel no-channel">
                <div className="no-channel-icon"><Radio size={26} /></div>
                <h3>Start with a channel</h3>
                <p>Create a space for your stream. You'll get a public viewer link and a place to manage moderators.</p>
              </div>
            ) : activeTab === "overview" ? (
              <>
                <article className="panel channel-summary">
                  <div className="channel-summary-top">
                    <div className="channel-avatar"><Radio size={24} /></div>
                    <div className="channel-summary-title"><span className="eyebrow">SELECTED CHANNEL</span><h3>{selectedChannel.displayName}</h3><span className="channel-url">/{selectedChannel.slug}</span></div>
                    <span className={selectedChannel.role === "owner" ? "role-tag owner" : "role-tag"}>{selectedChannel.role}</span>
                  </div>
                  <div className="viewer-link-box">
                    <div><span className="field-label">VIEWER SUBMISSION LINK</span><strong>{window.location.origin}/share/{selectedChannel.slug}</strong></div>
                    <button type="button" className="quiet-button" onClick={() => navigator.clipboard.writeText(`${window.location.origin}/share/${selectedChannel.slug}`)}><Copy size={15} /> Copy</button>
                  </div>
                </article>
                <div className="viewer-link-box overlay-link-box">
                  <div><span className="field-label">STREAM OVERLAY</span><strong>{window.location.origin}/overlay/{selectedChannel.slug}</strong></div>
                  <a className="quiet-button" href={"/overlay/" + selectedChannel.slug} target="_blank" rel="noopener noreferrer">Open overlay <ExternalLink size={15} /></a>
                </div>
                <div className="feature-grid">
                  <article className="feature-card"><div className="feature-icon blue"><Zap size={18} /></div><strong>Auto-approve by default</strong><p>Valid submissions join the queue automatically. Manual review is also available; smart mode currently uses manual review.</p></article>
                  <article className="feature-card"><div className="feature-icon green"><Users size={18} /></div><strong>Share the workload</strong><p>Invite trusted moderators to look after incoming interactions while you keep playing.</p></article>
                  <article className="feature-card"><div className="feature-icon yellow"><Headphones size={18} /></div><strong>Browser-side TTS</strong><p>Speech will be played by the stream desk browser, without a paid voice API.</p></article>
                </div>
              </>
            ) : activeTab === "team" ? (
              <article className="panel team-panel">
                <div className="panel-heading">
                  <div><div className="eyebrow">CHANNEL ACCESS</div><h3>People in {selectedChannel.displayName}</h3></div>
                  <span className="count-pill">{members.length}</span>
                </div>
                {selectedChannel.role === "owner" ? (
                  <div className="invite-create-row">
                    <div><strong>Invite a moderator</strong><span>Generate a private, one-time link that expires in 48 hours.</span></div>
                    <button className="primary-button" type="button" onClick={createInvitation}><Plus size={16} /> Create invite</button>
                  </div>
                ) : <div className="moderator-note"><Shield size={16} /> You have moderator access. Only the channel owner can invite or remove members.</div>}

                {inviteUrl && (
                  <div className="invite-result">
                    <div className="invite-result-icon"><CheckCircle2 size={18} /></div>
                    <div className="invite-result-content"><strong>Invitation link ready</strong><span>Expires {new Date(inviteExpiry).toLocaleString()}</span><code>{inviteUrl}</code></div>
                    <button className="quiet-button" type="button" onClick={copyInvitation}>{copyState ? <Check size={15} /> : <Copy size={15} />}{copyState ? "Copied" : "Copy link"}</button>
                  </div>
                )}


                {pendingInvitations.length > 0 && (
                  <section className="team-subsection">
                    <div className="team-subsection-heading">
                      <div><strong>Pending invitations</strong><span>{pendingInvitations.length} unused link{pendingInvitations.length === 1 ? "" : "s"}</span></div>
                    </div>
                    <div className="pending-invitation-list">
                      {pendingInvitations.map((invitation) => (
                        <div className="pending-invitation-row" key={invitation.id}>
                          <div>
                            <strong>Moderator invitation</strong>
                            <span>Expires {new Date(invitation.expiresAt).toLocaleString()}</span>
                          </div>
                          {selectedChannel.role === "owner" && (
                            <button
                              className="small-action reject"
                              type="button"
                              onClick={() => void revokeInvitation(invitation)}
                              disabled={revokingInvitationId === invitation.id}
                            >
                              {revokingInvitationId === invitation.id ? "Revoking…" : "Revoke"}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <div className="member-list">
                  {loadingMembers ? <div className="muted-empty">Loading members…</div> : members.map((member) => (
                    <div className="member-row" key={member.id}>
                      <span className="member-avatar">{member.image ? <img src={member.image} alt="" /> : member.name.slice(0, 1).toUpperCase()}</span>
                      <div className="member-details"><strong>{member.name}</strong><span>{member.email}</span></div>
                      <span className={member.role === "owner" ? "role-tag owner" : "role-tag"}>{member.role}</span>
                      {selectedChannel.role === "owner" && member.role === "moderator" && <button type="button" className="remove-button" onClick={() => removeMember(member)} aria-label={`Remove ${member.name}`} title="Remove moderator"><X size={16} /></button>}
                    </div>
                  ))}
                  {!loadingMembers && members.length === 0 && <div className="muted-empty">No members found.</div>}
                </div>
                <div className="team-footnote"><ShieldCheck size={15} /> Invitation links are bearer secrets. Share them only with people you trust.</div>

                <section className="team-subsection audit-log-section">
                  <div className="team-subsection-heading">
                    <div><strong>Recent activity</strong><span>Last 100 access and moderation events</span></div>
                    <button className="quiet-button" type="button" onClick={() => void refreshAudit(selectedChannel.slug)} disabled={loadingAudit}>
                      {loadingAudit ? "Refreshing…" : "Refresh"}
                    </button>
                  </div>
                  {auditError && <div className="form-error" role="alert">{auditError}</div>}
                  {loadingAudit && auditEvents.length === 0 ? (
                    <div className="muted-empty">Loading activity…</div>
                  ) : auditEvents.length === 0 ? (
                    <div className="muted-empty">No activity has been recorded yet.</div>
                  ) : (
                    <div className="audit-event-list">
                      {auditEvents.map((event) => (
                        <div className="audit-event-row" key={event.id}>
                          <span className="audit-event-mark"><ShieldCheck size={14} /></span>
                          <div className="audit-event-copy">
                            <strong>{formatAuditAction(event.action)}</strong>
                            <span>{event.actorName || "System"}</span>
                          </div>
                          <time>{new Date(event.createdAt).toLocaleString()}</time>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </article>
            ) : activeTab === "queue" ? (

              <article className="panel queue-panel">
                <div className="panel-heading">
                  <div><div className="eyebrow">SUBMISSION MODERATION</div><h3>Queue for {selectedChannel.displayName}</h3></div>
                  <button className="quiet-button" type="button" onClick={() => void refreshQueue(selectedChannel.slug)} disabled={loadingQueue}>
                    {loadingQueue ? "Refreshing…" : "Refresh"}
                  </button>
                </div>
                <div className="queue-summary">
                  <span><strong>{queueItems.length}</strong> active items</span>
                  <span>Oldest first · Max 100 shown</span>
                </div>
                {queueError && <div className="form-error page-error" role="alert">{queueError}</div>}
                {loadingQueue && queueItems.length === 0 ? (
                  <div className="muted-empty">Loading submissions…</div>
                ) : queueItems.length === 0 ? (
                  <div className="queue-empty">
                    <div className="no-channel-icon"><Radio size={23} /></div>
                    <strong>The queue is clear</strong>
                    <span>New viewer messages and media links will appear here.</span>
                  </div>
                ) : (
                  <div className="submission-list">
                    {queueItems.map((item) => (
                      <article className="submission-card" key={item.id}>
                        <div className="submission-main">
                          <div className="submission-meta">
                            <strong>{item.viewerName}</strong>
                            <span className={"submission-status " + item.status}>{item.status.replace("_", " ")}</span>
                            <time>{new Date(item.createdAt).toLocaleString()}</time>
                          </div>
                          {item.moderationReason && (
                            <div className="submission-flag"><ShieldCheck size={13} /> {item.moderationReason}</div>
                          )}
                          {item.message && <p>{item.message}</p>}
                          {item.submittedUrl && (
                            <a className="submission-link" href={item.submittedUrl} target="_blank" rel="noopener noreferrer">
                              <Link2 size={14} />
                              <span>{item.submittedUrl}</span>
                            </a>
                          )}
                          <span className="submission-kind">{item.mediaType}{item.provider ? " · " + item.provider : ""}</span>
                        </div>
                        <div className="submission-actions">
                          {item.status === "pending_review" && (
                            <>
                              <button type="button" className="small-action approve" onClick={() => void runQueueAction(item, "approve")} disabled={queueActionId === item.id}>Approve</button>
                              <button type="button" className="small-action reject" onClick={() => void runQueueAction(item, "reject")} disabled={queueActionId === item.id}>Reject</button>
                            </>
                          )}
                          {item.status === "queued" && (
                            <>
                              <button type="button" className="small-action approve" onClick={() => void runQueueAction(item, "start")} disabled={queueActionId === item.id}>Set playing</button>
                              <button type="button" className="small-action reject" onClick={() => void runQueueAction(item, "reject")} disabled={queueActionId === item.id}>Reject</button>
                            </>
                          )}
                          {item.status === "playing" && (
                            <button type="button" className="small-action approve" onClick={() => void runQueueAction(item, "complete")} disabled={queueActionId === item.id}>Mark done</button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
                <div className="team-footnote"><ShieldCheck size={15} /> Queue actions are recorded. The separate browser overlay is ready to open from Overview.</div>
              </article>

            ) : (
              <article className="panel settings-panel">
                <div className="panel-heading settings-heading">
                  <div>
                    <div className="eyebrow">CHANNEL CONFIGURATION</div>
                    <h3>Submission settings</h3>
                    <p>Control what viewers can send and how the queue is handled.</p>
                  </div>
                  {selectedChannel.role === "owner"
                    ? <span className="role-tag owner">Owner controls</span>
                    : <span className="role-tag">Read only</span>}
                </div>

                {settingsError && <div className="form-error page-error" role="alert">{settingsError}</div>}
                {loadingSettings || !channelSettings ? (
                  <div className="muted-empty">{loadingSettings ? "Loading settings…" : "Settings could not be loaded."}</div>
                ) : (
                  <form className="settings-form" onSubmit={saveChannelSettings}>
                    <section className="settings-section">
                      <div className="settings-section-heading">
                        <div><strong>Moderation mode</strong><span>Choose what happens after a viewer sends a valid submission.</span></div>
                      </div>
                      <div className="settings-mode-grid">
                        <label className={channelSettings.moderationMode === "auto" ? "settings-mode selected" : "settings-mode"}>
                          <input type="radio" name="moderationMode" value="auto" checked={channelSettings.moderationMode === "auto"} disabled={selectedChannel.role !== "owner"} onChange={() => updateSettings("moderationMode", "auto")} />
                          <strong>Auto approve</strong>
                          <span>Valid submissions enter the playback queue automatically.</span>
                        </label>
                        <label className={channelSettings.moderationMode === "manual" ? "settings-mode selected" : "settings-mode"}>
                          <input type="radio" name="moderationMode" value="manual" checked={channelSettings.moderationMode === "manual"} disabled={selectedChannel.role !== "owner"} onChange={() => updateSettings("moderationMode", "manual")} />
                          <strong>Manual review</strong>
                          <span>A moderator must approve every submission first.</span>
                        </label>
                        <label className={channelSettings.moderationMode === "smart" ? "settings-mode selected" : "settings-mode"}>
                          <input type="radio" name="moderationMode" value="smart" checked={channelSettings.moderationMode === "smart"} disabled={selectedChannel.role !== "owner"} onChange={() => updateSettings("moderationMode", "smart")} />
                          <strong>Smart moderation</strong>
                          <span>Matched terms or domains go to review. Clean submissions enter the queue automatically.</span>
                        </label>
                      </div>
                    </section>


                    {channelSettings.moderationMode === "smart" && (
                      <section className="settings-section">
                        <div className="settings-section-heading">
                          <div>
                            <strong>Smart moderation rules</strong>
                            <span>One word, phrase, or hostname per line. Up to 50 entries each.</span>
                          </div>
                        </div>
                        <div className="smart-rules-grid">
                          <label className="settings-field smart-rule-field">
                            <span>Blocked words and phrases</span>
                            <textarea
                              rows={5}
                              value={channelSettings.blockedTerms.join("\n")}
                              disabled={selectedChannel.role !== "owner"}
                              placeholder={"spoiler\nbuy followers"}
                              onChange={(event) => updateSettings(
                                "blockedTerms",
                                event.target.value.split(/[\r\n,]/).map((value) => value.trim().toLocaleLowerCase()).filter(Boolean).slice(0, 50),
                              )}
                            />
                            <small>Matches whole words and phrases, case-insensitively.</small>
                          </label>
                          <label className="settings-field smart-rule-field">
                            <span>Blocked domains</span>
                            <textarea
                              rows={5}
                              value={channelSettings.blockedDomains.join("\n")}
                              disabled={selectedChannel.role !== "owner"}
                              placeholder={"blocked.example\nspam.example"}
                              onChange={(event) => updateSettings(
                                "blockedDomains",
                                event.target.value.split(/[\r\n,]/).map((value) => value.trim().toLocaleLowerCase()).filter(Boolean).slice(0, 50),
                              )}
                            />
                            <small>Matches the exact host and its subdomains. Enter hostnames only, without a URL scheme or path.</small>
                          </label>
                        </div>
                        <p className="settings-note">This is a simple rule filter, not an AI classifier. Matched items remain hidden from playback until a moderator approves them.</p>
                      </section>
                    )}


                    <section className="settings-section">
                      <div className="settings-section-heading">
                        <div>
                          <strong>Channel blocklist</strong>
                          <span>Up to 200 words, domains, or exact HTTPS URLs. Matches go to review, even in Auto mode.</span>
                        </div>
                        <span className="count-pill">{blockedItems.length}</span>
                      </div>
                      {blockedItemsError && <div className="form-error" role="alert">{blockedItemsError}</div>}
                      {selectedChannel.role === "owner" && (
                        <form className="blocklist-add-form" onSubmit={addBlockedItem}>
                          <label>
                            Block type
                            <select value={blockedItemType} onChange={(event) => setBlockedItemType(event.target.value as BlockedItem["type"])}>
                              <option value="term">Word or phrase</option>
                              <option value="domain">Domain and subdomains</option>
                              <option value="url">Exact HTTPS URL</option>
                            </select>
                          </label>
                          <label className="blocklist-value-field">
                            Value
                            <input
                              value={blockedItemValue}
                              onChange={(event) => setBlockedItemValue(event.target.value)}
                              placeholder={blockedItemType === "term" ? "spam phrase" : blockedItemType === "domain" ? "spam.example" : "https://example.com/spam"}
                              maxLength={512}
                              required
                            />
                          </label>
                          <button className="quiet-button" type="submit" disabled={savingBlockedItem || !blockedItemValue.trim()}>
                            {savingBlockedItem ? "Adding…" : "Add block"}
                          </button>
                        </form>
                      )}
                      {loadingBlockedItems ? (
                        <div className="muted-empty">Loading blocklist…</div>
                      ) : blockedItems.length === 0 ? (
                        <div className="muted-empty">No blocked items yet.</div>
                      ) : (
                        <div className="blocked-item-list">
                          {blockedItems.map((item) => (
                            <div className="blocked-item-row" key={item.id}>
                              <span className="blocked-item-type">{item.type}</span>
                              <strong>{item.value}</strong>
                              {selectedChannel.role === "owner" && (
                                <button
                                  className="remove-button"
                                  type="button"
                                  aria-label={"Remove blocked item " + item.value}
                                  disabled={removingBlockedItemId === item.id}
                                  onClick={() => void removeBlockedItem(item)}
                                >
                                  {removingBlockedItemId === item.id ? "…" : <X size={15} />}
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {selectedChannel.role !== "owner" && (
                        <p className="settings-note">Only the channel owner can change the blocklist.</p>
                      )}
                    </section>

                    <section className="settings-section">
                      <div className="settings-section-heading">
                        <div><strong>Accepted submissions</strong><span>Turn off any type you do not want viewers to send.</span></div>
                      </div>
                      <div className="settings-toggle-list">
                        <label className="settings-toggle">
                          <span><strong>Text messages</strong><small>Plain messages and TTS</small></span>
                          <input type="checkbox" checked={channelSettings.allowText} disabled={selectedChannel.role !== "owner"} onChange={(event) => updateSettings("allowText", event.target.checked)} />
                        </label>
                        <label className="settings-toggle">
                          <span><strong>Direct images</strong><small>Public HTTPS image links</small></span>
                          <input type="checkbox" checked={channelSettings.allowDirectImages} disabled={selectedChannel.role !== "owner"} onChange={(event) => updateSettings("allowDirectImages", event.target.checked)} />
                        </label>
                        <label className="settings-toggle">
                          <span><strong>Direct videos</strong><small>Public HTTPS video links</small></span>
                          <input type="checkbox" checked={channelSettings.allowDirectVideos} disabled={selectedChannel.role !== "owner"} onChange={(event) => updateSettings("allowDirectVideos", event.target.checked)} />
                        </label>
                        <label className="settings-toggle">
                          <span><strong>Social links</strong><small>YouTube, TikTok, Instagram, X, and Twitch</small></span>
                          <input type="checkbox" checked={channelSettings.allowSocialEmbeds} disabled={selectedChannel.role !== "owner"} onChange={(event) => updateSettings("allowSocialEmbeds", event.target.checked)} />
                        </label>
                        <label className="settings-toggle">
                          <span><strong>Temporary file uploads</strong><small>Uguu hosting · auto-expires after 3 hours</small></span>
                          <input type="checkbox" checked={channelSettings.allowTemporaryUploads} disabled={selectedChannel.role !== "owner"} onChange={(event) => updateSettings("allowTemporaryUploads", event.target.checked)} />
                        </label>
                      </div>
                    </section>

                    <section className="settings-section">
                      <div className="settings-section-heading">
                        <div><strong>Queue and retention</strong><span>Set limits for incoming submissions and record retention.</span></div>
                      </div>
                      <div className="settings-fields-grid">
                        <label className="settings-field">
                          <span>Maximum active queue</span>
                          <select value={channelSettings.maxQueueLength} disabled={selectedChannel.role !== "owner"} onChange={(event) => updateSettings("maxQueueLength", Number(event.target.value))}>
                            <option value={10}>10 items</option>
                            <option value={30}>30 items</option>
                            <option value={50}>50 items</option>
                            <option value={100}>100 items</option>
                          </select>
                        </label>
                        <label className="settings-field">
                          <span>Maximum message length</span>
                          <select value={channelSettings.maxMessageLength} disabled={selectedChannel.role !== "owner"} onChange={(event) => updateSettings("maxMessageLength", Number(event.target.value))}>
                            <option value={120}>120 characters</option>
                            <option value={250}>250 characters</option>
                            <option value={500}>500 characters</option>
                          </select>
                        </label>
                        <label className="settings-field">
                          <span>Submission record retention</span>
                          <select value={channelSettings.submissionRetentionHours} disabled={selectedChannel.role !== "owner"} onChange={(event) => updateSettings("submissionRetentionHours", Number(event.target.value))}>
                            <option value={24}>1 day</option>
                            <option value={72}>3 days</option>
                            <option value={168}>7 days</option>
                            <option value={720}>30 days</option>
                          </select>
                        </label>
                      </div>
                      <p className="settings-note">Retention starts after an item is rejected or marked complete. Expired database records are removed by the scheduled cleanup job.</p>
                    </section>

                    {selectedChannel.role === "owner" ? (
                      <div className="settings-actions">
                        {settingsSaved && <span className="settings-saved"><CheckCircle2 size={15} /> Changes saved</span>}
                        <button className="primary-button" type="submit" disabled={savingSettings}>
                          {savingSettings ? "Saving…" : "Save settings"} <Check size={15} />
                        </button>
                      </div>
                    ) : (
                      <div className="moderator-note"><Shield size={16} /> Only the channel owner can change these settings.</div>
                    )}
                  </form>
                )}
              </article>
            )}

          </section>
        </section>

        <footer className="page-footer">
          <span>kotacet <span className="footer-separator">/</span> Free interaction for livestreams</span>
          <span>Self-hostable <span className="footer-separator">·</span> GPL-3.0</span>
        </footer>
      </main>
    </div>
  );
}

function App() {
  const shareMatch = window.location.pathname.match(/^\/share\/([^/]+)\/?$/);
  const overlayMatch = window.location.pathname.match(/^\/overlay\/([^/]+)\/?$/);
  const passwordResetMatch = window.location.pathname.match(/^\/reset-password\/?$/);

  try {
    if (passwordResetMatch) return <PasswordResetScreen />;
    if (shareMatch) return <SharePage slug={decodeURIComponent(shareMatch[1])} />;
    if (overlayMatch) return <OverlayPage slug={decodeURIComponent(overlayMatch[1])} />;
  } catch {
    return <main className="overlay-state"><h1>Invalid link</h1></main>;
  }

  return <WorkspaceApp />;
}

export default App;
