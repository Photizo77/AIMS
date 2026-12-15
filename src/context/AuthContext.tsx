// src/context/AuthContext.tsx
// ============================================================
// AIMS — authentication context.
// When the backend is configured (VITE_API_URL), sign-in goes through the
// AIMS API (JWT). When the API is unreachable or not configured, it falls
// back to the roster persona accounts so the app always works (demo mode).
// ============================================================
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User, Role } from '@/types';
import { ROLE_LABELS } from '@/config/roles';
import { LOGIN_STAFF, staffByEmail } from '@/data/roster';
import { userOpsGet } from '@/services/userOpsService';
import {
  apiEnabled,
  apiLogin,
  apiGoogleLogin,
  apiGoogleSignup,
  apiLogout,
  apiMe,
  apiUpdateProfile,
  type ProfilePatch,
  getCachedUser,
  getToken,
  setCachedUser,
  setToken,
  type ApiUser,
} from '@/lib/api';

// Persona accounts are derived from the unified staff roster —
// one source of truth for identity across the whole system.
const MOCK_USERS: Record<string, User> = Object.fromEntries(
  LOGIN_STAFF.map((s) => [
    s.loginEmail as string,
    {
      id: s.id,
      name: s.name,
      email: s.loginEmail as string,
      role: s.role,
      department: s.department,
      status: 'active',
      createdAt: '2025-01-15',
    } as User,
  ])
);

export interface LoginOutcome {
  user: User | null;
  error: string | null;
  /** 'api' = authenticated by the AIMS backend; 'local' = persona/demo fallback */
  mode: 'api' | 'local';
  /** Server error code, e.g. NO_AIMS_ACCOUNT or REQUEST_PENDING */
  code?: string;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  /** Whether the current session (if any) came from the backend API */
  authMode: 'api' | 'local';
  login: (email: string, password: string) => Promise<LoginOutcome>;
  loginWithGoogle: (credential: string) => Promise<LoginOutcome>;
  /** "Create account with Google": signs in if approved, else reports a pending request */
  signupWithGoogle: (credential: string) => Promise<LoginOutcome & { pendingEmail?: string }>;
  logout: () => void;
  getRoleLabel: (role: Role) => string;
  updateAvatar: (url: string) => void;
  /** Save your own name / picture / phone / personal details — to the server when signed in through it. */
  updateProfile: (patch: ProfilePatch) => Promise<{ ok: boolean; error?: string; user?: ApiUser }>;
  /** Show an account the server just returned (for example after an email change). */
  applyAccount: (account: ApiUser) => void;
}

/** Map a backend user to the frontend User shape (defensive on status). */
function toUser(apiUser: ApiUser): User {
  const status: User['status'] =
    apiUser.status === 'active' || apiUser.status === 'inactive' || apiUser.status === 'suspended'
      ? apiUser.status
      : 'active';
  return {
    id: apiUser.id,
    name: apiUser.name,
    email: apiUser.email,
    role: apiUser.role,
    department: apiUser.department ?? '',
    status,
    createdAt: apiUser.createdAt,
    avatarUrl: apiUser.avatarUrl,
  };
}

function personaFor(email: string): User | null {
  return MOCK_USERS[email.toLowerCase()] ?? null;
}

/**
 * A login issued through the onboarding pipeline, looked up by email.
 * Returns null when the email has no provisioned account.
 */
function onboardedUserByEmail(email: string): User | null {
  const hire = userOpsGet.onboardees().find(
    (o) => o.account && o.account.loginEmail.toLowerCase() === email.toLowerCase(),
  );
  if (!hire?.account) return null;
  const record = userOpsGet.users().find((u) => u.id === hire.account?.userRecordId);
  return {
    id: record?.id ?? hire.id,
    name: hire.name,
    email: hire.account.loginEmail,
    role: (record?.role ?? (hire.role as Role) ?? 'GRANT_WRITER') as Role,
    department: record?.department ?? hire.department ?? '',
    status: 'active',
    createdAt: hire.account.createdAt,
  };
}

/**
 * Resolve an authenticated backend identity to its AIMS record.
 *
 * The AIMS server is the source of truth: any active account it accepts may
 * sign in, with the name, role and department stored on the server (the
 * server also enforces that role on every request). Accounts are created in
 * User Management and removed or disabled there. A rostered person keeps
 * their roster id so records linked to that id still match.
 */
function resolveIdentity(apiUser: ApiUser): User | null {
  const rostered = staffByEmail(apiUser.email);
  const user = toUser(apiUser);
  return rostered ? { ...user, id: rostered.id, department: user.department || rostered.department } : user;
}

const NOT_PROVISIONED =
  'This account is not provisioned in AIMS. Only rostered users and employees onboarded through the pipeline can sign in — contact the System Administrator.';

/**
 * Logins issued through the onboarding pipeline. Provisioning writes a real
 * account (email + temporary password + role); those hire credentials must be
 * able to sign in, otherwise "give them a login" would only be a checklist tick.
 * Returns null when the email is unknown or the password does not match.
 */
function onboardedAccountFor(email: string, password: string): User | null {
  const hire = userOpsGet.onboardees().find(
    (o) => o.account && o.account.loginEmail.toLowerCase() === email,
  );
  if (!hire?.account) return null;
  if (hire.account.temporaryPassword && hire.account.temporaryPassword !== password) return null;
  return onboardedUserByEmail(email);
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Restore the cached backend session synchronously so the first render
  // already has the user — otherwise route guards redirect to /login on every
  // page reload (including the reload that applies freshly pulled server data).
  const [user, setUser] = useState<User | null>(() => {
    if (!apiEnabled || !getToken()) return null;
    const cached = getCachedUser();
    return cached ? resolveIdentity(cached) : null;
  });
  const [authMode, setAuthMode] = useState<'api' | 'local'>(() =>
    apiEnabled && getToken() && getCachedUser() ? 'api' : 'local'
  );

  // Restore a backend session on app load (token present → /auth/me).
  // Offline: keep the cached user so the app still works; rejected token:
  // clear the session.
  useEffect(() => {
    let cancelled = false;
    if (!apiEnabled) return;
    const token = getToken();
    if (!token) return;

    const cached = getCachedUser();
    if (cached) {
      const resolved = resolveIdentity(cached);
      if (resolved) {
        setUser(resolved);
        setAuthMode('api');
      } else {
        // A cached session for an account that is no longer provisioned
        setToken(null);
        setCachedUser(null);
      }
    }

    apiMe().then((res) => {
      if (cancelled) return;
      if (res.ok) {
        const resolved = resolveIdentity(res.data);
        if (!resolved) {
          setToken(null);
          setCachedUser(null);
          setUser(null);
          setAuthMode('local');
          return;
        }
        setUser(resolved);
        setCachedUser(res.data);
        setAuthMode('api');
      } else if (res.status === 401 || res.status === 403) {
        // Server says the token is invalid/expired. (Rate limits, 5xx and
        // network errors keep the cached session instead of signing out.)
        setToken(null);
        setCachedUser(null);
        setUser(null);
        setAuthMode('local');
      }
      // status 0 = network error: keep the cached session (offline mode)
    });

    return () => { cancelled = true; };
  }, []);

  // Shared by password and Google sign-in: turn the server's answer into a session
  const finishApiLogin = (res: Awaited<ReturnType<typeof apiLogin>>): LoginOutcome => {
    if (res.ok) {
      const apiUser = res.data.user;
      const u = resolveIdentity(apiUser);
      if (!u) {
        // Credentials are valid server-side, but this account is not part of
        // the AIMS roster (or an onboarded hire) — refuse entry.
        setToken(null);
        setCachedUser(null);
        return { user: null, error: NOT_PROVISIONED, mode: 'api' };
      }
      setToken(res.data.token);
      setCachedUser(apiUser);
      setUser(u);
      setAuthMode('api');
      return { user: u, error: null, mode: 'api' };
    }
    if (res.status !== 0) {
      // Server responded: invalid credentials or server error — no fallback.
      return { user: null, error: res.error || 'Invalid email or password', mode: 'api', code: res.code };
    }
    // Server unreachable. With a live backend configured we NEVER fall back
    // to the persona/onboarding logins — those accept any password.
    return { user: null, error: 'Cannot reach the AIMS server. Check your connection and try again.', mode: 'api' };
  };

  const signupWithGoogle = async (credential: string): Promise<LoginOutcome & { pendingEmail?: string }> => {
    if (!apiEnabled) return { user: null, error: 'Google sign-up needs the AIMS server.', mode: 'local' };
    const res = await apiGoogleSignup(credential);
    if (res.ok && res.data.status === 'signed_in') {
      return finishApiLogin({ ok: true, status: res.status, data: { user: res.data.user, token: res.data.token } });
    }
    if (res.ok && res.data.status === 'pending') return { user: null, error: null, mode: 'api', pendingEmail: res.data.email };
    return { user: null, error: res.ok ? 'Google sign-up failed. Try again.' : res.error || 'Google sign-up failed. Try again.', mode: 'api' };
  };

  /** "Continue with Google": the server checks the Google ID token and signs in an existing account */
  const loginWithGoogle = async (credential: string): Promise<LoginOutcome> => {
    if (!apiEnabled) return { user: null, error: 'Google sign-in needs the AIMS server.', mode: 'local' };
    return finishApiLogin(await apiGoogleLogin(credential));
  };

  const login = async (emailRaw: string, passwordRaw: string): Promise<LoginOutcome> => {
    const email = emailRaw.trim().toLowerCase();

    // 1) Real backend (when configured and reachable)
    if (apiEnabled) return finishApiLogin(await apiLogin(email, passwordRaw));

    // ── Demo mode only (no VITE_API_URL configured) ──
    // 2) Persona fallback: roster email, any password
    const persona = personaFor(email);
    if (persona) {
      setUser(persona);
      setAuthMode('local');
      return { user: persona, error: null, mode: 'local' };
    }

    // 3) Credentials issued in the onboarding pipeline (email + temporary password)
    const hired = onboardedAccountFor(email, passwordRaw);
    if (hired) {
      setUser(hired);
      setAuthMode('local');
      return { user: hired, error: null, mode: 'local' };
    }
    return { user: null, error: 'Invalid email or password', mode: 'local' };
  };

  const logout = () => {
    if (apiEnabled && getToken()) {
      apiLogout().catch(() => { /* fire and forget */ });
    }
    setToken(null);
    setCachedUser(null);
    setUser(null);
    setAuthMode('local');
  };

  const getRoleLabel = (role: Role) => ROLE_LABELS[role];
  const updateAvatar = (url: string) => { if (user) setUser({ ...user, avatarUrl: url }); };

  const applyAccount = (account: ApiUser) => {
    setCachedUser(account);
    setUser((u) => (u ? { ...u, name: account.name, email: account.email, avatarUrl: account.avatarUrl ?? undefined } : u));
  };

  const updateProfile = async (patch: ProfilePatch) => {
    if (!user) return { ok: false, error: 'Not signed in' };
    if (authMode === 'api' && apiEnabled && getToken()) {
      const res = await apiUpdateProfile(patch);
      if (!res.ok) return { ok: false, error: res.error };
      applyAccount(res.data);
      return { ok: true, user: res.data };
    }
    // Local/demo session: keep the change in this browser only
    setUser({
      ...user,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl ?? undefined } : {}),
    });
    return { ok: true };
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: user !== null,
        authMode,
        login,
        loginWithGoogle,
        signupWithGoogle,
        logout,
        getRoleLabel,
        updateAvatar,
        updateProfile,
        applyAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
