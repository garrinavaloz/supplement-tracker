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
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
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
