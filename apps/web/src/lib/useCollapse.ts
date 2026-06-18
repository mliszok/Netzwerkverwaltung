import { useState } from 'react';

/**
 * Klapp-Zustand für gruppierte Listen (Standort/Etage). Intern werden nur die
 * EINgeklappten Schlüssel gespeichert, d.h. standardmäßig ist alles offen.
 */
export function useCollapse() {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const isOpen = (key: string) => !collapsed.has(key);
  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  const allOpen = collapsed.size === 0;
  /** Umschalten: alles einklappen (alle Schlüssel) bzw. wieder aufklappen. */
  const toggleAll = (allKeys: string[]) => setCollapsed(allOpen ? new Set(allKeys) : new Set());

  return { isOpen, toggle, allOpen, toggleAll };
}
