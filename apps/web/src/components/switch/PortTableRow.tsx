import { memo } from 'react';
import {
  alpha,
  Box,
  InputBase,
  NativeSelect,
  TableCell,
  TableRow,
  Typography,
  type SxProps,
  type Theme,
} from '@mui/material';
import { portModeLabel } from '../../lib/labels';
import { connectionColors, connectionLabels, connectionSymbols, portConnection } from '../../lib/connectionStatus';
import { contrastText } from '../../theme';
import type { Port, PortMedium, PortMode, Vlan } from '../../types';
import { isFieldChanged, portToForm, type PortField, type PortPatch, type SetPortCell } from './portDraft';
import { DUPLEX_OPTIONS, portShortLabel } from './portUtils';
import { OutletOccupancy } from '../outlet/OutletOccupancy';
import { outletAtSwitchPort } from '../../lib/outletOccupancy';

const PORT_MEDIUM_LABEL: Record<PortMedium, string> = { COPPER: 'Kupfer', SFP: 'SFP' };

export interface PortTableRowProps {
  port: Port;
  /** Zeilenindex in Anzeige-Reihenfolge (für die Enter-Navigation: data-row). */
  index: number;
  /** Entwurf dieser Zeile (nur angefasste Zellen) – Identität bleibt stabil, solange die Zeile unberührt ist. */
  patch?: PortPatch;
  /** Konflikt-Begründung aus der letzten Prüfung/Speicherung. */
  conflict?: string;
  vlans: Vlan[];
  /** Spalte „Medium" (nur klassischer Switch). */
  showMedium: boolean;
  readOnly: boolean;
  /** ID der gemeinsamen <datalist> mit Geschwindigkeits-Vorschlägen. */
  speedListId: string;
  onCell: SetPortCell;
}

/** Gemeinsames Aussehen der Eingabezellen; geänderte Zellen sind dezent hinterlegt. */
const cellInputSx =
  (changed: boolean): SxProps<Theme> =>
  (theme) => ({
    width: '100%',
    fontSize: theme.typography.body2.fontSize,
    px: 0.75,
    border: 1,
    borderColor: changed ? 'warning.main' : 'divider',
    borderRadius: 1,
    bgcolor: changed ? alpha(theme.palette.warning.main, 0.14) : 'transparent',
    '&.Mui-focused': { borderColor: 'primary.main' },
    '& input, & select': { py: 0.5 },
  });

const vlanText = (v: Vlan) => `${v.vlanId} – ${v.name}`;

/**
 * Eine Zeile des Tabellenmodus. Per React.memo abgeschirmt: Eine Eingabe rendert
 * nur die betroffene Zeile neu (alle Props sind stabil, `patch` ändert sich nur für
 * die bearbeitete Zeile). Native Selects halten ~300 Felder leichtgewichtig und
 * lassen Enter für die Spaltennavigation frei.
 */
export const PortTableRow = memo(function PortTableRow({
  port,
  index,
  patch,
  conflict,
  vlans,
  showMedium,
  readOnly,
  speedListId,
  onCell,
}: PortTableRowProps) {
  const base = portToForm(port);
  const form = { ...base, ...patch };
  const changed = (f: PortField) => isFieldChanged(base, patch, f);
  const nav = (col: string, label: string) => ({
    'data-row': index,
    'data-col': col,
    'aria-label': `${label} Port ${port.name}`,
  });

  const statusDot = (
    <Box
      component="span"
      role="img"
      aria-label={connectionLabels[portConnection(port).state]}
      title={`${connectionLabels[portConnection(port).state]}: ${portConnection(port).reason}`}
      sx={{
        display: 'inline-block',
        width: 10,
        height: 10,
        borderRadius: '50%',
        mr: 1,
        bgcolor: connectionColors[portConnection(port).state],
        color: contrastText(connectionColors[portConnection(port).state]), fontSize: 9, lineHeight: '10px', textAlign: 'center',
      }}
    >{connectionSymbols[portConnection(port).state]}</Box>
  );
  const numberCell = (
    <TableCell sx={{ whiteSpace: 'nowrap' }}>
      {statusDot}
      {portShortLabel(port)}
      {outletAtSwitchPort(port) && <Box sx={{ mt: 0.5 }}><OutletOccupancy outlet={outletAtSwitchPort(port)!} onlyShared compact /></Box>}
    </TableCell>
  );

  if (readOnly) {
    const duplex = DUPLEX_OPTIONS.find((o) => o.value !== '' && o.value === base.duplex)?.label ?? base.duplex;
    return (
      <TableRow hover>
        {numberCell}
        <TableCell>{port.name}</TableCell>
        <TableCell>{base.description || '–'}</TableCell>
        <TableCell>{port.vlan ? vlanText(port.vlan) : '–'}</TableCell>
        <TableCell>{base.speed || '–'}</TableCell>
        <TableCell>{duplex || '–'}</TableCell>
        <TableCell>{portModeLabel[port.mode]}</TableCell>
        {showMedium && <TableCell>{PORT_MEDIUM_LABEL[base.medium]}</TableCell>}
      </TableRow>
    );
  }

  // Ein im Entwurf/Bestand gesetztes VLAN, das (noch) nicht in der Liste steht, bleibt wählbar.
  const vlanMissing = form.vlanId != null && !vlans.some((v) => v.id === form.vlanId);

  return (
    <TableRow
      hover
      sx={
        conflict
          ? (t) => ({
              bgcolor: alpha(t.palette.error.main, 0.1),
              '& > td:first-of-type': { boxShadow: `inset 3px 0 0 ${t.palette.error.main}` },
            })
          : undefined
      }
    >
      {numberCell}
      <TableCell sx={{ minWidth: 150 }}>
        <InputBase
          value={form.name}
          sx={cellInputSx(changed('name'))}
          error={!!conflict}
          inputProps={{
            ...nav('name', 'Name'),
            maxLength: 100,
            spellCheck: false,
            'aria-invalid': !!conflict || undefined,
          }}
          onChange={(e) => onCell(port.id, 'name', e.target.value)}
        />
        {conflict && (
          <Typography variant="caption" color="error" role="alert" sx={{ display: 'block', mt: 0.25 }}>
            {conflict}
          </Typography>
        )}
      </TableCell>
      <TableCell sx={{ minWidth: 200 }}>
        <InputBase
          value={form.description}
          sx={cellInputSx(changed('description'))}
          inputProps={{ ...nav('description', 'Beschreibung'), maxLength: 1000 }}
          onChange={(e) => onCell(port.id, 'description', e.target.value)}
        />
      </TableCell>
      <TableCell sx={{ minWidth: 160 }}>
        <NativeSelect
          value={form.vlanId ?? ''}
          input={<InputBase sx={cellInputSx(changed('vlanId'))} />}
          inputProps={nav('vlanId', 'VLAN')}
          onChange={(e) => onCell(port.id, 'vlanId', e.target.value === '' ? null : Number(e.target.value))}
        >
          <option value="">– kein VLAN –</option>
          {vlanMissing && (
            <option value={form.vlanId ?? ''}>
              {port.vlan && port.vlan.id === form.vlanId ? vlanText(port.vlan) : `VLAN #${form.vlanId}`}
            </option>
          )}
          {vlans.map((v) => (
            <option key={v.id} value={v.id}>
              {vlanText(v)}
            </option>
          ))}
        </NativeSelect>
      </TableCell>
      <TableCell sx={{ minWidth: 100 }}>
        <InputBase
          value={form.speed}
          sx={cellInputSx(changed('speed'))}
          placeholder="z. B. 1G"
          inputProps={{ ...nav('speed', 'Geschwindigkeit'), list: speedListId, maxLength: 200, autoComplete: 'off' }}
          onChange={(e) => onCell(port.id, 'speed', e.target.value)}
        />
      </TableCell>
      <TableCell sx={{ minWidth: 130 }}>
        <NativeSelect
          value={form.duplex}
          input={<InputBase sx={cellInputSx(changed('duplex'))} />}
          inputProps={nav('duplex', 'Duplex')}
          onChange={(e) => onCell(port.id, 'duplex', e.target.value)}
        >
          {DUPLEX_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
          {/* Freitext-Altwerte (z. B. aus Importen) nicht stillschweigend verlieren. */}
          {!DUPLEX_OPTIONS.some((o) => o.value === form.duplex) && <option value={form.duplex}>{form.duplex}</option>}
        </NativeSelect>
      </TableCell>
      <TableCell sx={{ minWidth: 110 }}>
        <NativeSelect
          value={form.mode}
          input={<InputBase sx={cellInputSx(changed('mode'))} />}
          inputProps={nav('mode', 'Modus')}
          onChange={(e) => onCell(port.id, 'mode', e.target.value as PortMode)}
        >
          {(Object.keys(portModeLabel) as PortMode[]).map((m) => (
            <option key={m} value={m}>
              {portModeLabel[m]}
            </option>
          ))}
        </NativeSelect>
      </TableCell>
      {showMedium && (
        <TableCell sx={{ minWidth: 110 }}>
          <NativeSelect
            value={form.medium}
            input={<InputBase sx={cellInputSx(changed('medium'))} />}
            inputProps={nav('medium', 'Medium')}
            onChange={(e) => onCell(port.id, 'medium', e.target.value as PortMedium)}
          >
            {(Object.keys(PORT_MEDIUM_LABEL) as PortMedium[]).map((m) => (
              <option key={m} value={m}>
                {PORT_MEDIUM_LABEL[m]}
              </option>
            ))}
          </NativeSelect>
        </TableCell>
      )}
    </TableRow>
  );
});
