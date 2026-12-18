// Innovation leads get the tabbed Innovations & Tasks module; everyone else keeps the Tasks page.
import { useAuth } from '@/context/AuthContext';
import { isInnovationLead } from '@/config/roles';
import { InnovationsHub } from '@/pages/InnovationsHub';
import { Tasks } from '@/pages/Tasks';

export function InnovationsRoute() {
  const { user } = useAuth();
  return user && isInnovationLead(user.role) ? <InnovationsHub /> : <Tasks />;
}
