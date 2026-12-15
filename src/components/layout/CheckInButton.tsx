// src/components/layout/CheckInButton.tsx
// Top-bar check-in / check-out, next to Forms. Both actions are allowed only
// when the device's GPS puts the person inside the ARDHI office geofence.
import { useState } from 'react';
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
  const { isCheckedIn, checkInTime, checkOutTime, checkIn, checkOut } = useAttendance();
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  const run = async () => {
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

  const title = isCheckedIn
    ? `Checked in at ${checkInTime} — tap to check out (office GPS required)`
    : checkOutTime
      ? `Checked out at ${checkOutTime} — tap to check in again (office GPS required)`
      : `Check in — you must be within ${OFFICE_GEOFENCE.radiusMeters} m of the ARDHI office`;

  return (
    <button
      onClick={run}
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
      {isCheckedIn && !busy && <span className="hidden lg:inline font-semibold opacity-70">· in {checkInTime}</span>}
    </button>
  );
}
