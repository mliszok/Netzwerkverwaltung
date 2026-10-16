export function discoveryLabel(source: string | null | undefined): string {
  return source === 'LLDP_CDP' ? 'LLDP + CDP' : source === 'LLDP' || source === 'CDP' ? source : 'Manuell';
}

export function isDiscovered(source: string | null | undefined): boolean {
  return source === 'LLDP' || source === 'CDP' || source === 'LLDP_CDP';
}

export function discoveryPortName(name: string | null | undefined): string {
  return (name ?? '').trim().toLowerCase()
    .replace(/^gigabitethernet(?=\d)/, 'gi')
    .replace(/^tengigabitethernet(?=\d)/, 'te')
    .replace(/^fastethernet(?=\d)/, 'fa')
    .replace(/^ethernet(?=\d)/, 'eth');
}
