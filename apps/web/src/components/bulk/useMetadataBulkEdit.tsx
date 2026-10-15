import { useState } from 'react';
import { Checkbox, TableCell } from '@mui/material';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import { queryScope } from '../../api/queryScope';
import type { HeaderAction } from '../PageHeader';
import { MetadataDialog, type Kind, type Item } from './MetadataDialog';
const names = { outlets: 'Datendosen', racks: 'Racks', patchpanels: 'Patchfelder' };
const label = (item: Item) => item.label ?? item.name ?? String(item.id);

/** Selection is scoped to the tenant and intersected with the current filter.
 * A dialog takes a snapshot so background updates cannot change its targets. */
export function useMetadataBulkEdit(kind: Kind, items: Item[], enabled: boolean) {
  const scope = queryScope.key + '_' + queryScope.epoch;
  const [selection, setSelection] = useState({ scope, ids: new Set<number>() });
  const [draft, setDraft] = useState<{ scope: string; items: Item[] } | null>(null);
  const ids = selection.scope === scope ? selection.ids : new Set<number>();
  const selected = items.filter(item => ids.has(item.id));
  const allChecked = items.length > 0 && selected.length === items.length;
  const clear = () => setSelection({ scope, ids: new Set() });
  const actions: HeaderAction[] = enabled && selected.length ? [
    { key: 'bulk-metadata', label: `Sammelbearbeitung (${selected.length})`, icon: <DoneAllIcon />, keepVisible: true, variant: 'contained', color: 'secondary', disabled: selected.length > 500, disabledReason: 'Maximal 500 Einträge je Sammelbearbeitung.', onClick: () => setDraft({ scope, items: [...selected] }) },
    { key: 'bulk-clear', label: 'Auswahl aufheben', variant: 'text', onClick: clear },
  ] : [];
  return {
    actions,
    header: enabled ? <TableCell padding="checkbox" sx={{ displayPrint: 'none' }}><Checkbox checked={allChecked} indeterminate={selected.length > 0 && !allChecked} onChange={() => setSelection({ scope, ids: allChecked ? new Set() : new Set(items.map(item => item.id)) })} slotProps={{ input: { 'aria-label': `Alle gefilterten ${names[kind]} auswählen` } }} /></TableCell> : null,
    cell: (item: Item) => enabled ? <TableCell padding="checkbox" onClick={event => event.stopPropagation()} sx={{ displayPrint: 'none' }}><Checkbox checked={ids.has(item.id)} onChange={() => setSelection(current => {
      const next = new Set(current.scope === scope ? current.ids : []);
      if (next.has(item.id)) next.delete(item.id); else next.add(item.id);
      return { scope, ids: next };
    })} slotProps={{ input: { 'aria-label': `${label(item)} auswählen` } }} /></TableCell> : null,
    dialog: enabled && draft?.scope === scope ? <MetadataDialog kind={kind} items={draft.items} onClose={() => setDraft(null)} onDone={clear} /> : null,
  };
}
