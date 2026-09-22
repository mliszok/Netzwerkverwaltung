import { useMemo, type MouseEvent } from 'react';
import { Box } from '@mui/material';
import type { Port, SwitchModel } from '../../types';
import { PortCell } from './PortCell';
import { portColumns } from './portUtils';

export interface PortGridProps {
  sw: SwitchModel;
  /** Im Drawer geöffneter Port. */
  activeId: number | null;
  /** Mehrfachauswahl. */
  selectedIds: ReadonlySet<number>;
  multiMode: boolean;
  onPortClick: (port: Port, event: MouseEvent<HTMLButtonElement>) => void;
}

/**
 * Grafische Port-Ansicht: Spalten zu je zwei Ports, Sondergruppe (SFP bzw. WAN)
 * abgesetzt. Flächen aus `theme.palette.surfaces` (hell/dunkel).
 */
export function PortGrid({ sw, activeId, selectedIds, multiMode, onPortClick }: PortGridProps) {
  const groups = useMemo(() => portColumns(sw), [sw]);
  return (
    <Box
      role="group"
      aria-label={`Ports von ${sw.hostname}`}
      sx={(t) => ({
        display: 'flex',
        gap: 0.7,
        overflowX: 'auto',
        p: 1,
        borderRadius: 2,
        bgcolor: t.palette.surfaces.portGrid,
      })}
    >
      {groups.map((group, gi) => (
        <Box
          key={gi}
          sx={(t) => ({
            display: 'flex',
            gap: 0.7,
            // Abstand zwischen Haupt- und Sondergruppe (Trennlinie).
            ...(gi > 0 && { ml: 2, pl: 2, borderLeft: `1px dashed ${t.palette.divider}` }),
          })}
        >
          {group.map((col, i) => (
            <Box key={i} sx={{ display: 'flex', flexDirection: 'column', gap: 0.7 }}>
              {col.map((p) => (
                <PortCell
                  key={p.id}
                  port={p}
                  multiMode={multiMode}
                  selected={multiMode && selectedIds.has(p.id)}
                  active={activeId === p.id}
                  onClick={onPortClick}
                />
              ))}
            </Box>
          ))}
        </Box>
      ))}
    </Box>
  );
}
