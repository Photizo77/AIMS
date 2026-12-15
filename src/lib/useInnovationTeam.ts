// src/lib/useInnovationTeam.ts
// The people an innovation lead can allocate work to: active innovators and
// heads of innovations, plus the lead herself. Comes from the server when it
// is linked; otherwise from the local onboarding directory and roster.

import { useEffect, useState } from 'react';
import { apiEnabled, apiInnovationTeam } from '@/lib/api';
import { getDirectoryEntries } from '@/services/employeeService';
import { ACTIVE_STAFF } from '@/data/roster';
import { useAuth } from '@/context/AuthContext';

export interface TeamPerson { name: string; email: string; isMe: boolean }

const TEAM_ROLES = new Set(['INNOVATOR', 'HEAD_OF_INNOVATIONS']);

function localTeam(): { name: string; email: string }[] {
  const fromDirectory = getDirectoryEntries()
    .filter((d) => TEAM_ROLES.has(d.role) && d.status === 'active')
    .map((d) => ({ name: d.name, email: d.email }));
  const fromRoster = ACTIVE_STAFF.filter((s) => TEAM_ROLES.has(s.role)).map((s) => ({ name: s.name, email: s.email }));
  return [...fromDirectory, ...fromRoster];
}

export function useInnovationTeam(): { team: TeamPerson[]; loading: boolean } {
  const { user } = useAuth();
  const [remote, setRemote] = useState<{ name: string; email: string }[] | null>(null);
  const [loading, setLoading] = useState(apiEnabled);

  useEffect(() => {
    if (!apiEnabled) return;
    let alive = true;
    apiInnovationTeam().then((res) => {
      if (!alive) return;
      setRemote(res.ok ? res.data.map((m) => ({ name: m.name, email: m.email })) : []);
      setLoading(false);
    });
    return () => { alive = false; };
  }, []);

  const base = apiEnabled ? remote ?? [] : localTeam();
  const seen = new Set<string>();
  const team: TeamPerson[] = [];
  if (user) { team.push({ name: user.name, email: user.email, isMe: true }); seen.add(user.name.toLowerCase()); }
  base.forEach((p) => {
    const key = p.name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    team.push({ ...p, isMe: false });
  });
  return { team, loading };
}
