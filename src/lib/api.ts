// src/lib/api.ts
// ============================================================
// AIMS — backend API client (single seam to the AIMS backend).
// Enabled only when VITE_API_URL is configured; otherwise every
// helper reports "not configured" and the app runs in demo mode.
// ============================================================

import type { Role } from '@/types';

const RAW_URL: string | undefined = import.meta.env.VITE_API_URL;
export const API_URL = (RAW_URL ?? '').replace(/\/+$/, '');
export const apiEnabled = API_URL.length > 0;

/** User shape returned by the backend — mirrors the frontend User type. */
export interface ApiUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  department: string;
  status: string;
  createdAt: string;
  avatarUrl?: string;
  /** Admin list only: the account has an unused activation code. */
  activationPending?: boolean;
}

// ── Token + cached session ──
const TOKEN_KEY = 'aims_auth_token';
const CACHE_KEY = 'aims_auth_user';

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

/** Headers for same-origin /api/* functions (chat, email, enrich-grant) — they require the AIMS token. */
export function functionHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export function setToken(token: string | null): void {
  try { if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}

export function getCachedUser(): ApiUser | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as ApiUser) : null;
  } catch { return null; }
}

export function setCachedUser(user: ApiUser | null): void {
  try { if (user) localStorage.setItem(CACHE_KEY, JSON.stringify(user)); else localStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
}

// ── Request helper ──
export interface ApiOk<T> { ok: true; status: number; data: T; }
export interface ApiErr { ok: false; status: number; error: string; detail?: Record<string, unknown> | null; }
export type ApiResult<T> = ApiOk<T> | ApiErr;

const REQUEST_TIMEOUT_MS = 15000;

export async function apiRequest<T = unknown>(
  path: string,
  opts: { method?: string; body?: unknown; auth?: boolean } = {}
): Promise<ApiResult<T>> {
  if (!apiEnabled) {
    return { ok: false, status: 0, error: 'Backend not configured (set VITE_API_URL)' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (opts.auth) {
      const token = getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(API_URL + path, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });

    const payload = await res.json().catch(() => null);

    if (!res.ok) {
      const message =
        payload?.message || payload?.error || `Request failed (${res.status})`;
      return { ok: false, status: res.status, error: message, detail: payload };
    }

    return { ok: true, status: res.status, data: (payload?.data as T) ?? (payload as T) };
  } catch {
    return { ok: false, status: 0, error: 'Cannot reach the AIMS server' };
  } finally {
    clearTimeout(timer);
  }
}

// ── Auth endpoints ──
export interface LoginResponse {
  user: ApiUser;
  token: string;
}

export function apiLogin(email: string, password: string): Promise<ApiResult<LoginResponse>> {
  return apiRequest<LoginResponse>('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

export function apiLogout(): Promise<ApiResult<unknown>> {
  return apiRequest('/auth/logout', { method: 'POST', auth: true });
}

/** Fetch the current user for the stored token (data.user unwrapped). */
export async function apiMe(): Promise<ApiResult<ApiUser>> {
  const res = await apiRequest<{ user: ApiUser }>('/auth/me', { auth: true });
  if (res.ok) return { ok: true, status: res.status, data: res.data.user };
  return res;
}

// ── My Account: edit your own profile / password ──
/** Save your own name and/or profile picture (data URL; null removes it). */
export async function apiUpdateProfile(patch: { name?: string; avatarUrl?: string | null }): Promise<ApiResult<ApiUser>> {
  const res = await apiRequest<{ user: ApiUser }>('/auth/me', { method: 'PATCH', body: patch, auth: true });
  if (res.ok) return { ok: true, status: res.status, data: res.data.user };
  return res;
}

/**
 * Change your own password. The server ends every other session and returns a
 * fresh token for this device, which is stored here so you stay signed in.
 */
export async function apiChangePassword(currentPassword: string, newPassword: string): Promise<ApiResult<{ token?: string }>> {
  const res = await apiRequest<{ token?: string }>('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword }, auth: true });
  if (res.ok && res.data?.token) setToken(res.data.token);
  return res;
}

// ── HR onboarding: real account provisioning (admin routes) ──
export interface ProvisionResult {
  user: ApiUser;
  credentials: { loginEmail: string; role?: Role };
  emailSent: boolean;
}

/** Every account on the server (System Administrator, ED, Company Administrator). */
export function apiListUsers(): Promise<ApiResult<ApiUser[]>> {
  return apiRequest<ApiUser[]>('/admin/users', { auth: true });
}

/** Activate or disable an account on the server. */
export function apiSetUserStatus(id: string, status: 'active' | 'inactive'): Promise<ApiResult<{ user: ApiUser }>> {
  return apiRequest<{ user: ApiUser }>(`/admin/users/${encodeURIComponent(id)}/status`, { method: 'PATCH', auth: true, body: { status } });
}

/** Email a new 6-digit activation code; the old password and sessions stop working. */
export function apiResendActivation(id: string): Promise<ApiResult<{ emailSent: boolean }>> {
  return apiRequest<{ emailSent: boolean }>(`/admin/users/${encodeURIComponent(id)}/resend-credentials`, { method: 'POST', auth: true });
}

/** Create a server account; the person is emailed a 6-digit activation code (valid 72 hours). */
export function apiProvisionUser(input: {
  email: string; name: string; role: Role; department?: string; phone?: string;
}): Promise<ApiResult<ProvisionResult>> {
  return apiRequest<ProvisionResult>('/admin/users', { method: 'POST', auth: true, body: input });
}

export function apiSetUserRole(id: string, role: Role): Promise<ApiResult<{ user: ApiUser }>> {
  return apiRequest<{ user: ApiUser }>(`/admin/users/${encodeURIComponent(id)}/role`, { method: 'PATCH', auth: true, body: { role } });
}

export function apiSetUserMfa(id: string, enabled: boolean): Promise<ApiResult<unknown>> {
  return apiRequest(`/admin/users/${encodeURIComponent(id)}/mfa`, { method: 'PATCH', auth: true, body: { enabled, method: 'email' } });
}
