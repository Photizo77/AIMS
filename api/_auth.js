// api/_auth.js
// ============================================================
// Shared guard for the Vercel functions (files starting with "_" are not
// served as routes). Every /api/* call must carry the AIMS sign-in token:
//   Authorization: Bearer <JWT from POST /auth/login>
// The token is checked against the AIMS backend (/auth/me), so a revoked
// or expired session is rejected too. Fails CLOSED: if the backend URL is
// not configured or the backend can't be reached, the request is refused.
// ============================================================

const API_URL = (process.env.AIMS_API_URL || process.env.VITE_API_URL || '').replace(/\/+$/, '');

/**
 * Resolve the signed-in AIMS user for this request, or send an error
 * response and return null.
 * @returns {Promise<{ id: string, email: string, role: string, name: string } | null>}
 */
export async function requireAimsUser(req, res) {
  const header = req.headers.authorization || req.headers.Authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(Array.isArray(header) ? header[0] : header);
  if (!match) {
    res.status(401).json({ ok: false, error: 'Sign in to AIMS first' });
    return null;
  }
  if (!API_URL) {
    res.status(503).json({ ok: false, error: 'AIMS backend is not configured' });
    return null;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const r = await fetch(`${API_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${match[1]}` },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!r.ok) {
      res.status(401).json({ ok: false, error: 'Your AIMS session is not valid — sign in again' });
      return null;
    }
    const payload = await r.json();
    const user = payload?.data?.user;
    if (!user?.id) {
      res.status(401).json({ ok: false, error: 'Your AIMS session is not valid — sign in again' });
      return null;
    }
    return user;
  } catch {
    res.status(503).json({ ok: false, error: 'Cannot verify your AIMS session right now' });
    return null;
  }
}

// Best-effort per-user rate limit (per warm function instance).
const buckets = new Map();

/** Returns false (and sends 429) when the user exceeded `max` calls per `windowMs`. */
export function rateLimit(res, key, max, windowMs) {
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    res.status(429).json({ ok: false, error: 'Too many requests — try again in a minute' });
    return false;
  }
  hits.push(now);
  buckets.set(key, hits);
  return true;
}
