import { useAuth } from '../store/auth';
import type { Role } from '../types';

export interface RolePermissions {
  role: Role | undefined;
  isAdmin: boolean;
  isTechnician: boolean;
  isReader: boolean;
  /** Anlegen/Bearbeiten erlaubt (Administrator oder Techniker). */
  canWrite: boolean;
  /** Löschen erlaubt (nur Administrator). */
  canDelete: boolean;
}

/**
 * Zentrale, einheitliche Ableitung der Schreibrechte aus der Benutzerrolle
 * (P2 „Reader-Patterns"). Ersetzt die früher pro Seite duplizierten
 * `role === 'ADMIN' || role === 'TECHNICIAN'`-Ausdrücke und verhindert, dass
 * einzelne Seiten auseinanderlaufen. Die Prüfung ist nur UI-Komfort – die
 * eigentliche Durchsetzung erfolgt serverseitig (RBAC-Guards).
 */
export function useRole(): RolePermissions {
  const role = useAuth((s) => s.user?.role);
  const isAdmin = role === 'ADMIN';
  const isTechnician = role === 'TECHNICIAN';
  return {
    role,
    isAdmin,
    isTechnician,
    isReader: role === 'READER',
    canWrite: isAdmin || isTechnician || role === 'SITE_ADMIN',
    canDelete: isAdmin,
  };
}
