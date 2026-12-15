// src/components/auth/GoogleSignInButton.tsx
// "Continue with Google". Shown only when the AIMS server has a Google client
// ID configured. Google returns an ID token; the server signs in the matching
// existing AIMS account (it never creates one).
import { useEffect, useRef, useState } from 'react';
import { apiEnabled, apiGoogleConfig } from '@/lib/api';

interface GoogleId {
  accounts: {
    id: {
      initialize: (o: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: string; auto_select?: boolean }) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
    };
  };
}

const SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

function loadScript(): Promise<GoogleId> {
  const w = window as unknown as { google?: GoogleId };
  if (w.google?.accounts?.id) return Promise.resolve(w.google);
  return new Promise((resolve, reject) => {
    let s = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    if (!s) {
      s = document.createElement('script');
      s.src = SCRIPT_SRC;
      s.async = true;
      document.head.appendChild(s);
    }
    s.addEventListener('load', () => (w.google ? resolve(w.google) : reject(new Error('Google did not load'))));
    s.addEventListener('error', () => reject(new Error('Google did not load')));
  });
}

export function GoogleSignInButton({ onCredential, disabled, text = 'continue_with' }: { onCredential: (credential: string) => void; disabled?: boolean; text?: 'continue_with' | 'signup_with' | 'signin_with' }) {
  const box = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const cb = useRef(onCredential);
  cb.current = onCredential;

  useEffect(() => {
    if (!apiEnabled) return;
    let alive = true;
    apiGoogleConfig().then((res) => {
      if (alive && res.ok && res.data.enabled && res.data.clientId) setClientId(res.data.clientId);
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!clientId || !box.current) return;
    let alive = true;
    loadScript()
      .then((g) => {
        if (!alive || !box.current) return;
        g.accounts.id.initialize({
          client_id: clientId,
          callback: (r) => { if (r.credential) cb.current(r.credential); },
        });
        g.accounts.id.renderButton(box.current, {
          type: 'standard', theme: 'outline', size: 'large', shape: 'pill',
          text, logo_alignment: 'center', width: box.current.offsetWidth || 320,
        });
      })
      .catch(() => { if (alive) setClientId(null); });
    return () => { alive = false; };
  }, [clientId]);

  if (!clientId) return null;

  return (
    <div className={disabled ? 'pointer-events-none opacity-60' : undefined}>
      <div className="flex items-center gap-3 my-4">
        <span className="h-px flex-1 bg-login-outline-variant/60" />
        <span className="text-[12px] text-login-secondary">or</span>
        <span className="h-px flex-1 bg-login-outline-variant/60" />
      </div>
      <div ref={box} className="w-full flex justify-center min-h-[44px]" />
    </div>
  );
}
