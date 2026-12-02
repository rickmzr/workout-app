"use strict";
// Google Drive sync.
// Keeps one file ("gym-picker-history.json") in the app's private Drive folder (appDataFolder),
// which this app can see but which doesn't show up among your normal Drive files.
// Sync is a merge: workouts from both sides are combined; deleted workouts are remembered
// ("deleted" list of workout dates) so clearing history doesn't get undone by the next sync.
//
// Browser-only apps get 1-hour access tokens and no refresh token, so a new token can only be
// requested during a tap (Google opens a popup that closes itself once you've agreed before).
// We therefore refresh the token when you tap Start workout / Finish / Sync now, and sync
// silently in the background whenever a token is still valid.

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const DRIVE_FILE = "gym-picker-history.json";
const driveEnabled = typeof GOOGLE_CLIENT_ID === "string" && GOOGLE_CLIENT_ID.length > 10;

const drive = {
  state: () => store.get("drive", { connected: false }),
  setState(patch) { store.set("drive", { ...drive.state(), ...patch }); },
  token: () => { const t = store.get("driveToken", null); return t && t.exp > Date.now() + 60000 ? t.value : null; },
  tokenClient: null,
  pending: null,     // resolve/reject for an in-flight token request
  syncing: null,     // promise of an in-flight sync
  status: "",        // last status message for the UI
};

// ---------- Google Identity Services ----------
let gisLoading = null;
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisLoading ??= new Promise((res, rej) => {
    const s = Object.assign(document.createElement("script"), { src: "https://accounts.google.com/gsi/client", async: true });
    s.onload = res; s.onerror = () => { gisLoading = null; rej(new Error("offline")); };
    document.head.appendChild(s);
  });
  return gisLoading;
}
function initTokenClient() {
  if (drive.tokenClient || !window.google?.accounts?.oauth2) return drive.tokenClient;
  drive.tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: DRIVE_SCOPE,
    callback: (r) => {
      const p = drive.pending; drive.pending = null;
      if (r.error || !r.access_token) return p?.reject(new Error(r.error || "denied"));
      store.set("driveToken", { value: r.access_token, exp: Date.now() + (r.expires_in || 3600) * 1000 });
      p?.resolve(r.access_token);
    },
    error_callback: (err) => { const p = drive.pending; drive.pending = null; p?.reject(new Error(err?.type || "popup_closed")); },
  });
  return drive.tokenClient;
}
// Must be called synchronously inside a tap handler (browsers block popups otherwise).
function requestToken(prompt = "") {
  const tc = initTokenClient();
  if (!tc) return Promise.reject(new Error("not_loaded"));
  return new Promise((resolve, reject) => {
    drive.pending = { resolve, reject };
    tc.requestAccessToken({ prompt });
  });
}

// ---------- Drive REST ----------
async function driveFetch(url, opts = {}) {
  const token = drive.token();
  if (!token) throw new Error("no_token");
  const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${token}` } });
  if (res.status === 401) { store.del("driveToken"); throw new Error("no_token"); }
  if (!res.ok) throw new Error(`drive_${res.status}`);
  return res;
}
async function findFile() {
  const q = encodeURIComponent(`name='${DRIVE_FILE}' and trashed=false`);
  const r = await driveFetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id)&pageSize=1`);
  return (await r.json()).files?.[0]?.id || null;
}
async function downloadFile(id) {
  const r = await driveFetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
  try { return await r.json(); } catch { return {}; }
}
async function uploadFile(id, data) {
  const body = JSON.stringify(data);
  if (id) {
    await driveFetch(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`,
      { method: "PATCH", headers: { "Content-Type": "application/json" }, body });
    return id;
  }
  const boundary = "gp" + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name: DRIVE_FILE, parents: ["appDataFolder"], mimeType: "application/json" });
  const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
  const r = await driveFetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id",
    { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: multipart });
  return (await r.json()).id;
}

// ---------- sync ----------
function markDirty() { if (drive.state().connected) drive.setState({ dirty: true }); }

function syncNow() {
  if (drive.syncing) return drive.syncing;
  drive.syncing = (async () => {
    setDriveStatus("Syncing…");
    let id = drive.state().fileId || await findFile();
    let remote = id ? await downloadFile(id).catch((e) => { if (e.message === "drive_404") { id = null; return {}; } throw e; }) : {};
    const local = store.get("history", []);
    const undeleted = new Set(store.get("undeleted", []));   // workouts you restored on purpose
    const deleted = [...new Set([...(store.get("deleted", [])), ...(Array.isArray(remote.deleted) ? remote.deleted : [])])]
      .filter((d) => typeof d === "number" && !undeleted.has(d));
    const gone = new Set(deleted);
    const byDate = new Map();
    for (const h of [...(cleanHistory(remote.history) || []), ...local]) if (!gone.has(h.date)) byDate.set(h.date, h);
    const merged = [...byDate.values()].sort((a, b) => b.date - a.date).slice(0, MAX_HISTORY);
    const changedLocally = merged.length !== local.length || merged.some((h, i) => h.date !== local[i]?.date);
    store.set("history", merged);
    store.set("deleted", deleted);
    id = await uploadFile(id, { app: "gym-picker", version: 1, updatedAt: new Date().toISOString(), history: merged, deleted });
    drive.setState({ fileId: id, lastSync: Date.now(), dirty: false });
    store.del("undeleted");
    if (changedLocally) refreshVisibleScreen();
    setDriveStatus("");
    return merged.length;
  })().catch((e) => {
    if (e.message === "drive_404") drive.setState({ fileId: null });
    setDriveStatus(e.message === "no_token" ? "" : navigator.onLine === false ? "Offline. Will sync later." : "Couldn't reach Google Drive. Will try again later.");
    throw e;
  }).finally(() => { drive.syncing = null; renderDriveCard(); });
  return drive.syncing;
}

// From a tap: get a token if needed (popup), then sync. Never throws.
function syncFromTap() {
  if (!driveEnabled || !drive.state().connected) return Promise.resolve(false);
  const go = () => syncNow().then(() => true, () => false);
  if (drive.token()) return go();
  if (!drive.tokenClient && !window.google?.accounts?.oauth2) { loadGis().catch(() => {}); return Promise.resolve(false); }
  return requestToken("").then(go, () => { renderDriveCard(); return false; });
}
// Without a tap: only sync if we still hold a valid token.
function syncQuietly() {
  if (!driveEnabled || !drive.state().connected) return;
  loadGis().then(initTokenClient).catch(() => {});
  if (drive.token()) syncNow().catch(() => {});
  else renderDriveCard();
}

function refreshVisibleScreen() {
  const cur = currentScreen();
  if (cur === "history") renderHistory();
  if (cur === "progress") renderProgressList();
  if (cur === "setup") renderStreakLine();
}

// ---------- UI ----------
function setDriveStatus(msg) { drive.status = msg; renderDriveCard(); }
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now"; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24); return d === 1 ? "yesterday" : `${d} days ago`;
};
function renderDriveCard() {
  const card = $("driveCard"); if (!card) return;
  const st = drive.state();
  if (!driveEnabled) {
    card.innerHTML = `<h3>Google Drive sync</h3><p class="muted">Not set up yet. Add a Google client ID to <code>config.js</code> (see the README).</p>`;
    return;
  }
  // load Google's sign-in script ahead of time so the Connect / Sync tap can open the popup right away
  loadGis().then(initTokenClient).catch(() => {});
  if (!st.connected) {
    card.innerHTML = `<h3>Google Drive sync</h3>
      <p class="muted">Save your workouts to your Google Drive automatically, and keep them in sync across phones.</p>
      <button id="driveConnect" class="primary wide">Connect Google Drive</button>
      ${drive.status ? `<p class="warn small-note">${esc(drive.status)}</p>` : ""}`;
    return;
  }
  const live = drive.token();
  let line;
  if (drive.status) line = esc(drive.status);
  else if (!st.lastSync) line = "Connected. Not synced yet.";
  else line = `<span class="ok">✓</span> Synced ${ago(st.lastSync)}.`;
  if (!drive.status && st.dirty) line += ` <span class="warn">Recent changes not synced yet.</span>`;
  if (!live && !drive.syncing) line += ` <span class="muted">Tap Sync now to sign in again.</span>`;
  card.innerHTML = `<h3>Google Drive sync</h3><p class="muted">${line}</p>
    <div class="row">
      <button id="driveSync" class="secondary" ${drive.syncing ? "disabled" : ""}>Sync now</button>
      <button id="driveDisconnect" class="ghost">Disconnect</button>
    </div>`;
}

document.addEventListener("click", (e) => {
  const id = e.target.closest("button")?.id;
  if (id === "driveConnect") {
    if (!window.google?.accounts?.oauth2) {
      setDriveStatus("Loading Google sign-in… tap Connect again in a moment.");
      loadGis().then(() => { initTokenClient(); setDriveStatus(""); }, () => setDriveStatus("Can't reach Google. Check your connection."));
      return;
    }
    requestToken("consent").then(() => {
      drive.setState({ connected: true, dirty: true });
      return syncNow();
    }).then(() => {}, (err) => setDriveStatus(/denied|access_denied|popup_closed/.test(err.message) ? "Connection cancelled." : "Couldn't connect. Try again."));
  }
  if (id === "driveSync") syncFromTap();
  if (id === "driveDisconnect") {
    if (!confirm("Stop syncing to Google Drive? Your workouts stay on this phone and in Drive.")) return;
    const t = store.get("driveToken", null);
    try { if (t && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t.value, () => {}); } catch {}
    store.del("driveToken"); store.del("drive"); drive.status = ""; renderDriveCard();
  }
});

// hooks from app.js (fired synchronously inside the tap, so a sign-in popup is allowed)
document.addEventListener("workout-start", () => { if (drive.state().connected && !drive.token()) syncFromTap(); });
document.addEventListener("history-changed", markDirty);
document.addEventListener("workout-finished", () => {
  const el = $("doneSync");
  if (!driveEnabled || !drive.state().connected) { el.textContent = ""; return; }
  el.textContent = "Saving to Google Drive…";
  syncFromTap().then((ok) => {
    el.innerHTML = ok ? `<span class="ok">✓</span> Saved to Google Drive` : "Not synced yet. It'll sync next time you open the app or tap Sync now.";
  });
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncQuietly(); });
window.addEventListener("online", syncQuietly);

renderDriveCard();
syncQuietly();
