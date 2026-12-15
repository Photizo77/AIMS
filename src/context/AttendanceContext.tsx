// src/context/AttendanceContext.tsx
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '@/context/AuthContext';
import { recordUserCheckIn, recordUserCheckOut } from '@/services/attendanceService';

export type CheckInMode = 'physical' | 'remote';

interface AttendanceState {
  isCheckedIn: boolean;
  checkInTime: string | null;
  checkOutTime: string | null;
  checkInMode: CheckInMode;
  location: string | null;
  /** True when a physical check-in passed the 200 m office geofence */
  locationVerified?: boolean;
  /** YYYY-MM-DD the state belongs to */
  day?: string;
}

interface AttendanceContextType extends AttendanceState {
  checkIn: (mode: CheckInMode, location: string, verified?: boolean) => void;
  checkOut: () => void;
}

const AttendanceContext = createContext<AttendanceContextType | undefined>(undefined);

const STORAGE_PREFIX = 'aims_attendance_';

function today(): string {
  const d = new Date(); // local calendar day (Kampala), not UTC
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const EMPTY: AttendanceState = { isCheckedIn: false, checkInTime: null, checkOutTime: null, checkInMode: 'physical', location: null, locationVerified: false };

// A saved check-in only counts for the day it was made.
function loadState(userId: string): AttendanceState {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + userId);
    if (raw) {
      const saved = JSON.parse(raw) as AttendanceState;
      if (saved.day === today()) return saved;
    }
  } catch { /* ignore */ }
  return EMPTY;
}

export function AttendanceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [state, setState] = useState<AttendanceState>(() => (user ? loadState(user.id) : EMPTY));
  const lastUserId = useRef<string | null>(user?.id ?? null);

  // Each person sees their own check-in. Check-in and check-out are done by
  // the person from the top bar, verified by GPS at the ARDHI office; signing
  // in or out of AIMS no longer checks anyone in or out.
  useEffect(() => {
    const id = user?.id ?? null;
    if (id !== lastUserId.current) {
      lastUserId.current = id;
      setState(id ? loadState(id) : EMPTY);
    }
  }, [user]);

  // Write-through save, so a user switch can never copy one person's state to another
  const save = (next: AttendanceState) => {
    if (user) {
      try { localStorage.setItem(STORAGE_PREFIX + user.id, JSON.stringify(next)); } catch { /* ignore */ }
    }
    setState(next);
  };

  const checkIn = (mode: CheckInMode, location: string, verified = false) => {
    const now = new Date();
    const timeString = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    // Write the check-in into the attendance register (physical only when geofence-verified).
    try { recordUserCheckIn(user?.id ?? '', user?.name, mode, location, verified); } catch { /* register unavailable */ }
    save({
      isCheckedIn: true,
      checkInTime: timeString,
      checkOutTime: null,
      checkInMode: mode,
      location,
      locationVerified: mode === 'physical' ? verified : false,
      day: today(),
    });
  };

  const checkOut = () => {
    const now = new Date();
    const timeString = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    // Stamp the register record with the check-out time (duration is computed there).
    try { recordUserCheckOut(user?.id ?? ''); } catch { /* register unavailable */ }
    save({ ...state, isCheckedIn: false, checkOutTime: timeString, day: today() });
  };

  return (
    <AttendanceContext.Provider value={{ ...state, checkIn, checkOut }}>
      {children}
    </AttendanceContext.Provider>
  );
}

export function useAttendance() {
  const ctx = useContext(AttendanceContext);
  if (!ctx) throw new Error('useAttendance must be used within AttendanceProvider');
  return ctx;
}
