// src/components/layout/CheckInButton.tsx
// Top-bar check-in / check-out, next to Forms. Checking in asks one thing:
// physical or remote. Physical check-in and check-out are allowed only when the
// device's GPS is inside the ARDHI office geofence; remote uses no location.
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { useAttendance } from '@/context/AttendanceContext';
import { logGeofenceAttempt } from '@/services/attendanceService';
import { OFFICE_GEOFENCE, haversineDistance } from '@/config/geofence';
import { cn } from '@/lib/utils';

type Fix = { ok: true; distance: number } | { ok: false; message: string; distance?: number };

function locate(): Promise<Fix> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({ ok: false, message: 'This browser cannot share its location, so check-in is not possible here.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const distance = haversineDistance(latitude, longitude, OFFICE_GEOFENCE.latitude, OFFICE_GEOFENCE.longitude);
        if (distance <= OFFICE_GEOFENCE.radiusMeters) resolve({ ok: true, distance });
        else resolve({ ok: false, distance, message: `You are ${Math.round(distance)} m from the ARDHI office. Check-in and check-out only work within ${OFFICE_GEOFENCE.radiusMeters} m.` });
      },
      (err) => {
        let message = 'Your location could not be read. Try again.';
        if (err.code === err.PERMISSION_DENIED) message = 'Location is blocked. Allow location for AIMS in your browser, then try again.';
        if (err.code === err.POSITION_UNAVAILABLE) message = 'Your location is unavailable. Turn on GPS or location services and try again.';
        if (err.code === err.TIMEOUT) message = 'Finding your location took too long. Try again.';
        resolve({ ok: false, message });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  });
}

export function CheckInButton() {
  const { user } = useAuth();
  const { showToast } = useNotifications();
  const { isCheckedIn, checkInTime, checkOutTime, checkInMode, checkIn, checkOut } = useAttendance();
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!choosing) return;
    wrap.current?.querySelector<HTMLButtonElement>('[data-choice]')?.focus();
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setChoosing(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setChoosing(false); trigger.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [choosing]);

  if (!user) return null;

  const remote = isCheckedIn && checkInMode === 'remote';

  const physical = async () => {
    setChoosing(false);
    setBusy(true);
    const fix = await locate();
    setBusy(false);
    const action = isCheckedIn ? 'Check-out' : 'Check-in';
    if (!fix.ok) {
      if (fix.distance !== undefined) logGeofenceAttempt(user.id, user.name, fix.distance, `${action} outside the office`);
      showToast({ title: `${action} blocked`, message: fix.message, type: 'error' });
      return;
    }
    const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    if (isCheckedIn) {
      checkOut();
      showToast({ title: 'Checked out', message: `Checked out at ${time}, ARDHI Office.`, type: 'success' });
    } else {
      checkIn('physical', 'ARDHI Office, Kampala', true);
      showToast({ title: 'Checked in', message: `Checked in at ${time}, ARDHI Office.`, type: 'success' });
    }
  };

  const workRemotely = () => {
    setChoosing(false);
    checkIn('remote', 'Remote', false);
    showToast({ title: 'Checked in', message: `Checked in at ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}, working remotely.`, type: 'success' });
  };

  const leaveRemote = () => {
    checkOut();
    showToast({ title: 'Checked out', message: `Checked out at ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}, remote.`, type: 'success' });
  };

  const title = remote
    ? `Checked in remotely at ${checkInTime} — tap to check out`
    : isCheckedIn
    ? `Checked in at ${checkInTime} — tap to check out (office GPS required)`
    : checkOutTime
      ? `Checked out at ${checkOutTime} — tap to check in again`
      : 'Check in — physical or remote';

  return (
    <div className="relative" ref={wrap}>
    <button
      ref={trigger}
      onClick={remote ? leaveRemote : isCheckedIn ? physical : () => setChoosing((c) => !c)}
      aria-haspopup={isCheckedIn ? undefined : 'true'}
      aria-expanded={isCheckedIn ? undefined : choosing}
      disabled={busy}
      title={title}
      className={cn(
        'flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-bold transition-colors shadow-sm',
        busy
          ? 'bg-slate-200 text-slate-500 cursor-wait'
          : isCheckedIn
            ? 'bg-white text-aims-green ring-1 ring-inset ring-current hover:bg-aims-green/5'
            : 'bg-aims-green text-white hover:opacity-90'
      )}
    >
      <span className={cn('material-symbols-outlined text-[18px]', busy && 'animate-spin')}>
        {busy ? 'progress_activity' : isCheckedIn ? 'logout' : 'location_on'}
      </span>
      <span className="hidden sm:inline">
        {busy ? 'Locating…' : isCheckedIn ? `Check out` : 'Check in'}
      </span>
      {isCheckedIn && !busy && <span className="hidden lg:inline font-semibold opacity-70">· {remote ? 'Remote' : 'Physical'}, in {checkInTime}</span>}
    </button>
    {choosing && !isCheckedIn && (
      <div role="group" aria-label="How are you working today?" className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 z-50 sm:w-72 bg-white border border-slate-200 rounded-2xl shadow-xl p-3.5 space-y-2.5">
        <p className="text-sm font-bold text-slate-900">How are you working today?</p>
        {([
          { label: 'Physical', sub: 'At the office, checks location', icon: 'apartment', go: physical },
          { label: 'Remote', sub: 'Anywhere else, no location check', icon: 'home', go: workRemotely },
        ]).map((o) => (
          <button key={o.label} type="button" data-choice onClick={o.go} className="w-full flex items-center gap-3 text-left border border-slate-300 rounded-xl p-3 hover:bg-[#E6F4EC] transition-colors">
            <span className="w-10 h-10 rounded-full bg-[#E6F4EC] text-[#0F6B3E] flex items-center justify-center shrink-0"><span className="material-symbols-outlined text-[20px]" aria-hidden="true">{o.icon}</span></span>
            <span>
              <span className="block text-sm font-bold text-slate-900">{o.label}</span>
              <span className="block text-xs font-semibold text-slate-600">{o.sub}</span>
            </span>
          </button>
        ))}
      </div>
    )}
    </div>
  );
}
