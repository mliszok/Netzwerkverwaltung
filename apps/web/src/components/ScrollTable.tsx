import { TableContainer, Table, TableHead, TableBody, TableRow, TableSortLabel, Box, Button, Checkbox, Dialog, DialogTitle, DialogContent, DialogActions, IconButton, Stack, TextField, Typography, type TableProps } from '@mui/material';
import { Children, cloneElement, Fragment, isValidElement, useId, useState, type ReactNode, type ReactElement } from 'react';
import { EMPTY_TABLE, useTablePreferences } from '../lib/tablePreferences';
type Element = ReactElement<Record<string, unknown>>;
const nodeText = (node: ReactNode): string => Children.toArray(node).map(n => {
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (!isValidElement(n)) return '';
  const p = (n as Element).props;
  return typeof p.label === 'string' || typeof p.label === 'number' ? String(p.label) : nodeText(p.children as ReactNode);
}).join(' ').trim();
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
export function ScrollTable({ children, scope, ...tableProps }: TableProps & { children: ReactNode; scope?: string }) {
  const [settings, setSettings] = useTablePreferences(scope ?? 'detail');
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const head = Children.toArray(children).find(n => isValidElement(n) && n.type === TableHead) as Element | undefined;
  const headerRow = head ? Children.toArray(head.props.children as ReactNode).find(isValidElement) as Element | undefined : undefined;
  const headers = Children.toArray(headerRow?.props.children as ReactNode);
  const names = headers.map(nodeText);
  const ids = headers.map((cell, i) => isValidElement(cell) && typeof (cell as Element).props['data-column-id'] === 'string' ? String((cell as Element).props['data-column-id']) : names[i] ? 'label:' + names[i] : 'control:' + (isValidElement(cell) && (cell as Element).props.padding === 'checkbox' ? 'selection' : 'actions') + ':' + headers.slice(0, i).filter((_, index) => !names[index]).length);
  const configurable = names.map((label, index) => ({ label, index, id: ids[index] })).filter(c => c.label && c.label !== 'Aktionen');
  const identity = configurable[0]?.id;
  const externalSort = headers.some(cell => isValidElement(cell) && Children.toArray((cell as Element).props.children as ReactNode).some(n => isValidElement(n) && n.type === TableSortLabel));
  const sortIndex = externalSort || settings.sort == null ? -1 : ids.indexOf(settings.sort);
  const order = [...new Set([...settings.order.filter(id => ids.includes(id)), ...ids])];
  const visible = order.filter(id => id === identity || !settings.hidden.includes(id) || !names[ids.indexOf(id)] || names[ids.indexOf(id)] === 'Aktionen');
  const orderedCells = (cells: ReactNode[]) => visible.map(id => {
    const cell = cells[ids.indexOf(id)];
    return isValidElement(cell) ? cloneElement(cell as Element, { key: id, sx: [(cell as Element).props.sx ?? {}, settings.widths[id] ? { minWidth: settings.widths[id], width: settings.widths[id] } : {}, id.startsWith('control:') || names[ids.indexOf(id)] === 'Aktionen' ? { displayPrint: 'none' } : {}] }) : cell;
  });
  const transform = (nodes: ReactNode, inBody = false): ReactNode => {
    const arr = Children.toArray(nodes).map(node => {
      if (!isValidElement(node)) return node;
      const el = node as Element;
      if (Number(el.props.colSpan) > 1) return cloneElement(el, { colSpan: visible.length });
      if (el.type === TableRow) {
        const cells = Children.toArray(el.props.children as ReactNode);
        if (cells.some(c => isValidElement(c) && Number((c as Element).props.colSpan) > 1)) return cloneElement(el, {}, cells.map(c => isValidElement(c) ? cloneElement(c as Element, { colSpan: visible.length }) : c));
        const mapped = inBody || externalSort ? cells : cells.map((cell, index) => {
          if (!isValidElement(cell) || !names[index] || ['Aktionen', 'Farbe'].includes(names[index]) || (cell as Element).props['data-sortable'] === false) return cell;
          return cloneElement(cell as Element, { sortDirection: sortIndex === index ? settings.direction : false }, <TableSortLabel active={sortIndex === index} direction={sortIndex === index ? settings.direction : 'asc'} onClick={() => setSettings({ ...settings, sort: ids[index], direction: sortIndex === index && settings.direction === 'asc' ? 'desc' : 'asc' })}>{(cell as Element).props.children as ReactNode}</TableSortLabel>);
        });
        const valueCell = cells[sortIndex];
        const value = isValidElement(valueCell) ? (valueCell as Element).props['data-sort-value'] ?? nodeText(valueCell) : nodeText(valueCell);
        return cloneElement(el, { 'data-sort-value': sortIndex >= 0 ? String(value ?? '') : undefined }, orderedCells(mapped));
      }
      return el.props.children ? cloneElement(el, {}, transform(el.props.children as ReactNode, inBody || el.type === TableBody)) : el;
    });
    const firstRow = (node: ReactNode): Element | undefined => {
      if (!isValidElement(node)) return undefined;
      const el = node as Element;
      if (el.type === Fragment) return firstRow(Children.toArray(el.props.children as ReactNode)[0]);
      if (el.type !== TableRow || el.props['data-sort-value'] === undefined) return undefined;
      return el;
    };
    if (inBody && sortIndex >= 0) {
      for (let start = 0; start < arr.length;) {
        if (!firstRow(arr[start])) { start++; continue; }
        let end = start;
        while (end < arr.length && firstRow(arr[end])) end++;
        const sorted = arr.slice(start, end).sort((a, b) => {
          const av = String(firstRow(a)?.props['data-sort-value'] ?? ''), bv = String(firstRow(b)?.props['data-sort-value'] ?? '');
          const missing = (value: string) => !value || value === '-' || value === '–';
          return missing(av) !== missing(bv) ? (missing(av) ? 1 : -1) : collator.compare(av, bv) * (settings.direction === 'desc' ? -1 : 1);
        });
        arr.splice(start, end - start, ...sorted); start = end;
      }
    }
    return arr;
  };
  const move = (id: string, by: number) => { const next = [...order], from = next.indexOf(id), to = from + by; if (to < 0 || to >= next.length) return; [next[from], next[to]] = [next[to], next[from]]; setSettings({ ...settings, order: next }); };
  return <>
    {scope && <Box sx={{ displayPrint: 'none', display: 'flex', justifyContent: 'flex-end', mb: 1 }}><Button size="small" onClick={() => setOpen(true)}>Spalten und Ansicht</Button></Box>}
    <TableContainer sx={{ overflowX: 'auto' }}><Table {...tableProps}>{scope ? transform(children) : children}</Table></TableContainer>
    <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm" aria-labelledby={titleId}><DialogTitle id={titleId}>Spalten und Ansicht</DialogTitle><DialogContent><Typography variant="body2" sx={{ mb: 2 }}>Sortierung über die Spaltenüberschrift. Die Identitätsspalte bleibt sichtbar. Frühere numerische Spaltenkonfigurationen werden einmalig zurückgesetzt.</Typography>
    {order.map(id => configurable.find(c => c.id === id)).filter(c => !!c).map(c => <Stack key={c.id} direction={{ xs: 'column', sm: 'row' }} sx={{ alignItems: { xs: 'stretch', sm: 'center' }, gap: 1, mb: 2 }}>
      <Stack direction="row" sx={{ alignItems: 'center', flex: 1 }}><Checkbox disabled={c.id === identity} checked={visible.includes(c.id)} onChange={e => setSettings({ ...settings, hidden: e.target.checked ? settings.hidden.filter(id => id !== c.id) : [...settings.hidden, c.id] })} slotProps={{ input: { 'aria-label': c.label + ' anzeigen' } }} /><Typography sx={{ flex: 1 }}>{c.label}</Typography><IconButton aria-label={c.label + ' nach links'} onClick={() => move(c.id, -1)}>←</IconButton><IconButton aria-label={c.label + ' nach rechts'} onClick={() => move(c.id, 1)}>→</IconButton></Stack>
      <TextField size="small" type="number" label="Breite (px)" value={settings.widths[c.id] ?? 140} sx={{ width: { xs: '100%', sm: 120 } }} onChange={e => setSettings({ ...settings, widths: { ...settings.widths, [c.id]: Math.min(600, Math.max(60, Number(e.target.value))) } })} />
    </Stack>)}</DialogContent><DialogActions><Button onClick={() => setSettings(EMPTY_TABLE)}>Zurücksetzen</Button><Button onClick={() => setOpen(false)}>Schließen</Button></DialogActions></Dialog>
  </>;
}
