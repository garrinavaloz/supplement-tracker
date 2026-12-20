// ===== SUPABASE CLIENT + SILENT SIGN-IN =====
// Shared by every page: provides `sb` (the Supabase client) and `Auth.guard()`.
//
// There is no login screen in normal use. The database itself stays locked
// (Row Level Security, see enable_rls.sql): only a signed-in session can read or
// write data. This file signs in for you, silently, using the first of these
// that works:
//   1. A session this browser already saved (the normal case after first use).
//   2. Credentials in `local-config.js` -- a file that is git-ignored, so it
//      never reaches GitHub. Only used when the app is opened from this PC
//      (localhost / file). See local-config.example.js.
//   3. A one-time "pairing" link: open the site once as
//        https://<site>/#pair=<base64 of email:password>
//      The part after # is never sent to any server, and is erased from the
//      address bar immediately. The session is then saved on that device.
//   4. Last resort only: a small screen (auth-login.js) where you can paste the
//      pairing code once (needed for the iPhone home-screen app, which has its
//      own storage separate from Safari) or sign in with email and password.
//
// NEVER put the password (or the pairing link) in this repo: it is public.
const SUPABASE_URL = 'https://elcyebukretkvlwiutcd.supabase.co';
// This is the *public* anon key. It is safe to publish only because RLS blocks
// all access without a signed-in session.
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVsY3llYnVrcmV0a3Zsd2l1dGNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU0MTE5MjIsImV4cCI6MjA5MDk4NzkyMn0.upensdcqZOeK2-TXDc-SvIqXFhpXSNv-QsToBe5bS88';
// ===== DATABASE REQUEST WRAPPER =====
// 1. Supabase returns at most 1,000 rows per request and silently drops the
//    rest. Reads that do not ask for a specific range are fetched page by page
//    and stitched together, so logs never get cut off as history grows.
// 2. A failed save (or load) shows a small message instead of failing silently.
const DB_PAGE_SIZE = 1000;
let _lastErrorToast = 0;
function showErrorToast(message) {
  const now = Date.now();
  if (now - _lastErrorToast < 4000 || !document.body) return;
  _lastErrorToast = now;
  const el = document.createElement('div');
  el.setAttribute('role', 'alert');
  el.textContent = message;
  el.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);max-width:88%;z-index:10000;background:#3b1219;color:#fecdd3;border:1px solid #fb7185;border-radius:12px;padding:10px 14px;font:600 13px/1.4 -apple-system,Inter,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5);text-align:center;';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 5000);
}

async function dbFetch(input, init) {
  init = init || {};
  const url = typeof input === 'string' ? input : input.url;
  const method = String(init.method || (typeof input !== 'string' && input.method) || 'GET').toUpperCase();
  const isRest = url.indexOf('/rest/v1/') !== -1;
  if (!isRest) return fetch(input, init);

  const headers = new Headers(init.headers || (typeof input !== 'string' ? input.headers : undefined));
  const u = new URL(url);
  const isRead = method === 'GET';
  const pageable = isRead && !headers.has('Range') && !u.searchParams.has('limit') &&
    !u.searchParams.has('offset') && !/vnd\.pgrst\.object/.test(headers.get('Accept') || '');
  const failMsg = isRead ? "Couldn't load some data. Check your connection." : "Couldn't save your change. Check your connection and try again.";

  try {
    if (!pageable) {
      const res = await fetch(input, init);
      if (!res.ok && !(isRead && (res.status === 404 || res.status === 406 || u.searchParams.has('limit')))) showErrorToast(failMsg);
      return res;
    }
    let all = [], first = null;
    for (let from = 0; ; from += DB_PAGE_SIZE) {
      const h = new Headers(headers);
      h.set('Range-Unit', 'items');
      h.set('Range', from + '-' + (from + DB_PAGE_SIZE - 1));
      const res = await fetch(input, Object.assign({}, init, { headers: h }));
      if (from > 0 && res.status === 416) break; // ran past the end
      if (!res.ok) { if (res.status !== 404 && res.status !== 406) showErrorToast(failMsg); return res; }
      if (!first) first = res;
      const rows = await res.clone().json();
      if (!Array.isArray(rows)) return first;
      all = all.concat(rows);
      if (rows.length < DB_PAGE_SIZE) break;
    }
    if (all.length <= DB_PAGE_SIZE && first && !first.bodyUsed) {
      // single page: hand back the original response untouched
      if (all.length < DB_PAGE_SIZE) return first;
    }
    return new Response(JSON.stringify(all), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    showErrorToast(failMsg);
    throw e;
  }
}

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  global: { fetch: dbFetch }
});

const Auth = {
  async guard() {
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (session) return;

      const creds = this._pairingCredentials() || await this._localCredentials();
      if (creds) {
        const { error } = await sb.auth.signInWithPassword(creds);
        if (!error) return;
        console.warn('Silent sign-in failed:', error.message);
      }
    } catch (e) {
      console.warn('Silent sign-in error:', e);
    }
    await this._loadLoginScreen();
  },

  // One-time pairing link: #pair=base64(email:password)
  _pairingCredentials() {
    const m = location.hash.match(/[#&]pair=([^&]+)/);
    if (!m) return null;
    history.replaceState(null, '', location.pathname + location.search); // erase it right away
    return this.decodePairCode(m[1]);
  },

  // Turns a pairing code (base64 of email:password) into credentials.
  decodePairCode(code) {
    try {
      const decoded = atob(decodeURIComponent(String(code).trim()));
      const i = decoded.indexOf(':');
      if (i < 1) return null;
      return { email: decoded.slice(0, i), password: decoded.slice(i + 1) };
    } catch (e) { return null; }
  },

  // Private credentials file, honoured only on this PC.
  _localCredentials() {
    const h = location.hostname;
    const isLocal = location.protocol === 'file:' || h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
    if (!isLocal) return Promise.resolve(null);
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'local-config.js';
      s.onload = () => resolve(window.SUPTRACK_LOCAL && window.SUPTRACK_LOCAL.email ? window.SUPTRACK_LOCAL : null);
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
  },

  _loadLoginScreen() {
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'auth-login.js';
      s.onload = () => this._showLogin().then(resolve);
      s.onerror = () => { document.body.insertAdjacentHTML('beforeend', '<p style="color:#fb7185;padding:20px">Could not sign in. Check your connection.</p>'); };
      document.head.appendChild(s);
    });
  },

  async signOut() {
    await sb.auth.signOut();
    location.reload();
  }
};
