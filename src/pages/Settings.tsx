// src/pages/Settings.tsx
// ============================================================
// AIMS — My Account. Two tabs:
//   Profile  — picture (shrunk in the browser before upload), your details,
//              sign-in email (confirmed by a code) and personal (KYC) details.
//              The user id, role and department stay locked.
//   Settings — notification preferences and a password change
// Reached from the top-bar profile menu and the "My Account" sidebar item.
// ============================================================
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { userOpsGet } from '@/services/userOpsService';
import { apiChangePassword, apiConfirmEmailChange, apiEnabled, apiMe, apiRequestEmailChange, type Kyc } from '@/lib/api';
import { cn } from '@/lib/utils';
import { EmailPreferences } from '@/components/settings/EmailPreferences';

type Tab = 'profile' | 'settings';

const AVATAR_MAX_PX = 256;

/** Shrink a picture to at most 256 px and re-encode it, so a large phone photo uploads quickly. */
function shrinkImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, AVATAR_MAX_PX / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) { URL.revokeObjectURL(url); reject(new Error('no canvas')); return; }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable image')); };
    img.src = url;
  });
}

const sectionCls = 'bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 flex flex-col gap-6';
const labelCls = 'block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5';
const inputCls = 'w-full h-11 px-3.5 border border-slate-300 rounded-[10px] text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-aims-green/50';
const lockedCls = 'w-full h-11 px-3.5 border border-slate-200 rounded-[10px] text-sm bg-slate-50 text-slate-500';

function SectionHeading({ title, hint }: { title: string; hint: string }) {
  return (
    <div>
      <h2 className="text-[17px] font-bold text-slate-900">{title}</h2>
      <p className="text-[13px] text-slate-500 mt-1">{hint}</p>
    </div>
  );
}

export function Settings() {
  const { user, authMode, updateProfile, applyAccount } = useAuth();
  const { showToast } = useNotifications();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'settings' ? 'settings' : 'profile';
  const setTab = (t: Tab) => setParams(t === 'profile' ? {} : { tab: t }, { replace: true });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [imgError, setImgError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [name, setName] = useState(user?.name ?? '');
  const [savingName, setSavingName] = useState(false);
  const [phone, setPhone] = useState('');
  const [kyc, setKyc] = useState<Kyc>({});
  const [saved, setSaved] = useState<{ phone: string; kyc: Kyc }>({ phone: '', kyc: {} });
  const [detailsLoaded, setDetailsLoaded] = useState(false);

  // Changing the sign-in email: password + new address, then the emailed code.
  const [emailStep, setEmailStep] = useState<'idle' | 'request' | 'confirm'>('idle');
  const [newEmail, setNewEmail] = useState('');
  const [emailPw, setEmailPw] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [emailMsg, setEmailMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);

  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwError, setPwError] = useState<string | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  const serverSession = apiEnabled && authMode === 'api';

  // Phone and personal details live on the server; load them once.
  useEffect(() => {
    if (!serverSession) return;
    let live = true;
    void apiMe().then((res) => {
      if (!live || !res.ok) return;
      const p = res.data.phone ?? '';
      const k = res.data.kyc ?? {};
      setPhone(p); setKyc(k); setSaved({ phone: p, kyc: k }); setDetailsLoaded(true);
    });
    return () => { live = false; };
  }, [serverSession]);

  if (!user) return null;
  const myAccount = userOpsGet.users().find((u) => u.id === user.id);
  const setK = (key: keyof Kyc) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setKyc((k) => ({ ...k, [key]: e.target.value }));
  const detailsChanged =
    name.trim() !== user.name || phone.trim() !== saved.phone || JSON.stringify(kyc) !== JSON.stringify(saved.kyc);

  const startEmailChange = () => {
    setEmailStep('request'); setNewEmail(''); setEmailPw(''); setEmailCode(''); setEmailMsg(null);
  };
  const handleEmailRequest = async (e: FormEvent) => {
    e.preventDefault();
    setEmailBusy(true); setEmailMsg(null);
    const res = await apiRequestEmailChange(newEmail.trim(), emailPw);
    setEmailBusy(false);
    if (!res.ok) { setEmailMsg({ text: res.error, error: true }); return; }
    setEmailPw('');
    setEmailStep('confirm');
    setEmailMsg({ text: `We emailed a 6-digit code to ${newEmail.trim()}. It expires in 30 minutes.`, error: false });
  };
  const handleEmailConfirm = async (e: FormEvent) => {
    e.preventDefault();
    setEmailBusy(true); setEmailMsg(null);
    const res = await apiConfirmEmailChange(newEmail.trim(), emailCode.trim());
    setEmailBusy(false);
    if (!res.ok) { setEmailMsg({ text: res.error, error: true }); return; }
    applyAccount(res.data);
    setEmailStep('idle');
    showToast({ title: 'Email updated', message: `Sign in with ${res.data.email} from now on.`, type: 'success' });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) {
      showToast({ title: 'Not a picture', message: 'Choose a PNG or JPEG image.', type: 'error' });
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await shrinkImage(file);
      const res = await updateProfile({ avatarUrl: dataUrl });
      if (!res.ok) throw new Error(res.error);
      setImgError(false);
      showToast({ title: 'Picture updated', message: 'Your profile picture has been saved.', type: 'success' });
    } catch (err) {
      showToast({ title: 'Upload failed', message: (err as Error).message || 'Could not read that picture.', type: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const handleRemovePhoto = async () => {
    const res = await updateProfile({ avatarUrl: null });
    if (res.ok) showToast({ title: 'Picture removed', message: 'Your initial is shown instead.', type: 'success' });
    else showToast({ title: 'Could not remove', message: res.error ?? 'Try again.', type: 'error' });
  };

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      showToast({ title: 'Name too short', message: 'Enter your full name.', type: 'error' });
      return;
    }
    setSavingName(true);
    const cleanKyc = Object.fromEntries(Object.entries(kyc).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])) as Kyc;
    const res = await updateProfile(serverSession ? { name: trimmed, phone: phone.trim(), kyc: cleanKyc } : { name: trimmed });
    setSavingName(false);
    if (res.ok) {
      if (res.user) {
        const p = res.user.phone ?? '';
        const k = res.user.kyc ?? {};
        setPhone(p); setKyc(k); setSaved({ phone: p, kyc: k });
      }
      showToast({ title: 'Profile saved', message: 'Your details have been updated.', type: 'success' });
    } else showToast({ title: 'Save failed', message: res.error ?? 'Try again.', type: 'error' });
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwError(null);
    if (pw.next.length < 8) { setPwError('Use at least 8 characters for the new password.'); return; }
    if (pw.next !== pw.confirm) { setPwError('The two new passwords do not match.'); return; }
    setSavingPw(true);
    const res = await apiChangePassword(pw.current, pw.next);
    setSavingPw(false);
    if (!res.ok) { setPwError(res.error); return; }
    setPw({ current: '', next: '', confirm: '' });
    showToast({ title: 'Password updated', message: 'Use your new password next time you sign in.', type: 'success' });
  };

  const tabs: { id: Tab; label: string; icon: string }[] = [
    { id: 'profile', label: 'Profile', icon: 'person' },
    { id: 'settings', label: 'Settings', icon: 'settings' },
  ];

  return (
    <div className="max-w-[880px] mx-auto px-2 sm:px-6 py-6 sm:py-10 flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-[28px] font-extrabold text-black tracking-tight">My account</h1>
        <p className="text-[15px] text-slate-600">Manage your profile and account settings.</p>
      </div>

      <div role="tablist" className="flex gap-1 border-b border-slate-200">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'flex items-center gap-1.5 h-11 px-4 -mb-px border-b-[3px] text-sm font-bold transition-colors',
              tab === t.id ? 'text-aims-navy border-aims-navy' : 'text-slate-500 border-transparent hover:text-slate-800'
            )}
          >
            <span className="material-symbols-outlined text-[18px]">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'profile' && (
        <div className="flex flex-col gap-6">
          <section className={sectionCls}>
            <SectionHeading title="Profile picture" hint="This photo appears beside your name across AIMS." />
            <div className="flex items-center gap-6 flex-wrap">
              {user.avatarUrl && !imgError ? (
                <img src={user.avatarUrl} alt={user.name} className="w-24 h-24 rounded-full border border-slate-200 object-cover shrink-0" onError={() => setImgError(true)} />
              ) : (
                <div className="w-24 h-24 rounded-full bg-aims-green flex items-center justify-center text-white text-4xl font-bold shrink-0">{user.name.charAt(0)}</div>
              )}
              <div className="flex flex-col gap-2 flex-1 min-w-[240px]">
                <div className="flex gap-2 flex-wrap">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="flex items-center gap-1.5 h-11 px-[18px] bg-aims-navy text-white rounded-[10px] text-sm font-bold hover:opacity-90 disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[18px]">photo_camera</span>
                    {uploading ? 'Uploading…' : 'Upload picture'}
                  </button>
                  {user.avatarUrl && (
                    <button onClick={handleRemovePhoto} className="h-11 px-[18px] bg-white text-slate-600 border border-slate-200 rounded-[10px] text-sm font-semibold hover:bg-slate-50">
                      Remove
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  PNG or JPEG. Big pictures are made smaller before they are sent, so a large phone photo is fine and uploading stays quick.
                </p>
              </div>
              <input type="file" ref={fileInputRef} onChange={handlePhotoUpload} accept="image/png,image/jpeg" className="hidden" />
            </div>
          </section>

          <form onSubmit={handleSaveName} className={sectionCls}>
            <SectionHeading
              title="Profile details"
              hint={serverSession
                ? 'Keep your contact and personal details up to date. Your user ID, role and department are set by an administrator.'
                : 'Your email, role and department are set by an administrator.'}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
              <div>
                <label htmlFor="p-name" className={labelCls}>Full name</label>
                <input id="p-name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} autoComplete="name" />
              </div>
              <div>
                <label htmlFor="p-email" className={labelCls}>Sign-in email</label>
                <div className="flex gap-2">
                  <input id="p-email" value={user.email} disabled className={lockedCls} />
                  {serverSession && emailStep === 'idle' && (
                    <button type="button" onClick={startEmailChange} className="h-11 px-4 shrink-0 bg-white text-aims-navy border border-slate-300 rounded-[10px] text-sm font-bold hover:bg-slate-50">
                      Change
                    </button>
                  )}
                </div>
              </div>
              {serverSession && (
                <div>
                  <label htmlFor="p-phone" className={labelCls}>Telephone</label>
                  <input id="p-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+256 700 000000" className={inputCls} autoComplete="tel" disabled={!detailsLoaded} />
                </div>
              )}
              <div>
                <label htmlFor="p-id" className={labelCls}>User ID</label>
                <input id="p-id" value={myAccount?.userCode ?? user.id} disabled title="Your user ID cannot be changed" className={cn(lockedCls, 'font-mono text-xs')} />
              </div>
              <div>
                <label htmlFor="p-role" className={labelCls}>Role</label>
                <input id="p-role" value={user.role.replace(/_/g, ' ')} disabled className={lockedCls} />
              </div>
              <div>
                <label htmlFor="p-dept" className={labelCls}>Department</label>
                <input id="p-dept" value={user.department || '—'} disabled className={lockedCls} />
              </div>
            </div>
            {serverSession && (
              <div className="flex flex-col gap-5 pt-5 border-t border-slate-100">
                <div>
                  <h3 className="text-[15px] font-bold text-slate-900">Personal details</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Used by HR for your staff record. Only you and HR administrators can see them.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
                  <div>
                    <label htmlFor="k-dob" className={labelCls}>Date of birth</label>
                    <input id="k-dob" type="date" value={kyc.dateOfBirth ?? ''} onChange={setK('dateOfBirth')} max={new Date().toISOString().slice(0, 10)} className={inputCls} disabled={!detailsLoaded} />
                  </div>
                  <div>
                    <label htmlFor="k-gender" className={labelCls}>Gender</label>
                    <select id="k-gender" value={kyc.gender ?? ''} onChange={setK('gender')} className={inputCls} disabled={!detailsLoaded}>
                      <option value="">Not given</option>
                      <option value="female">Female</option>
                      <option value="male">Male</option>
                      <option value="other">Other</option>
                      <option value="prefer_not_to_say">Prefer not to say</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="k-nat" className={labelCls}>Nationality</label>
                    <input id="k-nat" value={kyc.nationality ?? ''} onChange={setK('nationality')} placeholder="Ugandan" className={inputCls} disabled={!detailsLoaded} />
                  </div>
                  <div>
                    <label htmlFor="k-nin" className={labelCls}>National ID number (NIN)</label>
                    <input id="k-nin" value={kyc.nationalId ?? ''} onChange={setK('nationalId')} className={cn(inputCls, 'font-mono')} autoComplete="off" disabled={!detailsLoaded} />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="k-addr" className={labelCls}>Home address</label>
                    <input id="k-addr" value={kyc.address ?? ''} onChange={setK('address')} placeholder="Village, town, district" className={inputCls} autoComplete="street-address" disabled={!detailsLoaded} />
                  </div>
                  <div>
                    <label htmlFor="k-nok" className={labelCls}>Next of kin</label>
                    <input id="k-nok" value={kyc.nextOfKinName ?? ''} onChange={setK('nextOfKinName')} placeholder="Full name" className={inputCls} disabled={!detailsLoaded} />
                  </div>
                  <div>
                    <label htmlFor="k-nokrel" className={labelCls}>Relationship</label>
                    <input id="k-nokrel" value={kyc.nextOfKinRelationship ?? ''} onChange={setK('nextOfKinRelationship')} placeholder="Spouse, parent, sibling…" className={inputCls} disabled={!detailsLoaded} />
                  </div>
                  <div>
                    <label htmlFor="k-nokphone" className={labelCls}>Next of kin telephone</label>
                    <input id="k-nokphone" type="tel" value={kyc.nextOfKinPhone ?? ''} onChange={setK('nextOfKinPhone')} placeholder="+256 700 000000" className={inputCls} disabled={!detailsLoaded} />
                  </div>
                </div>
              </div>
            )}
            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="submit"
                disabled={savingName || !detailsChanged}
                className="h-11 px-[22px] bg-aims-green text-white rounded-[10px] text-sm font-bold hover:opacity-90 disabled:opacity-50"
              >
                {savingName ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>

          {serverSession && emailStep !== 'idle' && (
            <form onSubmit={emailStep === 'request' ? handleEmailRequest : handleEmailConfirm} className={sectionCls}>
              <SectionHeading
                title="Change your sign-in email"
                hint="We send a code to the new address to make sure it is yours. Your old address is told once the change is made."
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
                <div>
                  <label htmlFor="e-new" className={labelCls}>New email</label>
                  <input id="e-new" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} disabled={emailStep === 'confirm'} className={emailStep === 'confirm' ? lockedCls : inputCls} autoComplete="email" />
                </div>
                {emailStep === 'request' ? (
                  <div>
                    <label htmlFor="e-pw" className={labelCls}>Current password</label>
                    <input id="e-pw" type="password" required value={emailPw} onChange={(e) => setEmailPw(e.target.value)} className={inputCls} autoComplete="current-password" />
                  </div>
                ) : (
                  <div>
                    <label htmlFor="e-code" className={labelCls}>6-digit code</label>
                    <input id="e-code" inputMode="numeric" pattern="\d{6}" maxLength={6} required value={emailCode} onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, ''))} className={cn(inputCls, 'font-mono tracking-[0.3em]')} autoComplete="one-time-code" />
                  </div>
                )}
              </div>
              {emailMsg && <p role="status" className={cn('text-sm', emailMsg.error ? 'text-red-600' : 'text-slate-600')}>{emailMsg.text}</p>}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                {emailStep === 'confirm' && (
                  <button type="button" onClick={() => { setEmailStep('request'); setEmailCode(''); setEmailMsg(null); }} className="h-11 px-[18px] text-sm font-semibold text-slate-600 hover:text-slate-900">
                    Use a different email
                  </button>
                )}
                <button type="button" onClick={() => setEmailStep('idle')} className="h-11 px-[18px] bg-white text-slate-600 border border-slate-200 rounded-[10px] text-sm font-semibold hover:bg-slate-50">
                  Cancel
                </button>
                <button type="submit" disabled={emailBusy} className="h-11 px-[22px] bg-aims-navy text-white rounded-[10px] text-sm font-bold hover:opacity-90 disabled:opacity-60">
                  {emailBusy ? 'Please wait…' : emailStep === 'request' ? 'Email me a code' : 'Confirm new email'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {tab === 'settings' && (
        <div className="flex flex-col gap-6">
          {/* Email notifications — saved on the AIMS server */}
          <EmailPreferences />

          <form onSubmit={handleChangePassword} className={sectionCls}>
            <SectionHeading title="Reset password" hint="Use at least 8 characters. You stay signed in on this device after the change." />
            {serverSession ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
                  <div className="sm:col-span-2 sm:max-w-[calc(50%-12px)]">
                    <label htmlFor="pw-cur" className={labelCls}>Current password</label>
                    <input id="pw-cur" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className={inputCls} required />
                  </div>
                  <div>
                    <label htmlFor="pw-new" className={labelCls}>New password</label>
                    <input id="pw-new" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className={inputCls} required />
                  </div>
                  <div>
                    <label htmlFor="pw-conf" className={labelCls}>Confirm new password</label>
                    <input id="pw-conf" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} className={inputCls} required />
                  </div>
                </div>
                {pwError && (
                  <p role="alert" className="text-sm font-semibold text-red-600 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[16px]">error</span>{pwError}
                  </p>
                )}
                <div className="flex justify-between items-center gap-4 flex-wrap pt-2 border-t border-slate-100">
                  <Link to="/forgot-password" className="text-[13px] font-semibold text-aims-navy hover:text-aims-green">
                    Forgot your current password?
                  </Link>
                  <button type="submit" disabled={savingPw} className="h-11 px-[22px] bg-aims-navy text-white rounded-[10px] text-sm font-bold hover:opacity-90 disabled:opacity-60">
                    {savingPw ? 'Updating…' : 'Update password'}
                  </button>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-600 bg-slate-50 border border-slate-100 rounded-[10px] px-4 py-3">
                Password changes need a sign-in through the AIMS server. Sign out and sign in with your AIMS account to change it here.
              </p>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
