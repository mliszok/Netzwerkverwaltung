import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Box, Typography } from '@mui/material';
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
  /**
   * Port, zu dem beim Öffnen per Link gesprungen werden soll (ins Sichtfeld
   * scrollen + kurz hervorheben). `null`, wenn der Port auf der Seite selbst
   * gewählt wurde – dann darf die Seite nicht springen.
   */
  revealId?: number | null;
}

/**
 * Grafische Port-Ansicht: Spalten zu je zwei Ports, Sondergruppe (SFP bzw. WAN)
 * abgesetzt. Flächen aus `theme.palette.surfaces` (hell/dunkel).
 *
 * Ist das Raster breiter als sein Container (Smartphone), zeigen ein Verlauf
 * am rechten Rand und eine Zeile darunter, dass es weitergeht – beides
 * verschwindet, sobald bis zum Ende gescrollt ist.
 */
export function PortGrid({ sw, activeId, selectedIds, multiMode, onPortClick, revealId = null }: PortGridProps) {
  const groups = useMemo(() => portColumns(sw), [sw]);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Rechts noch verborgene Ports? Gemessen statt geschätzt: scrollWidth gegen
  // sichtbare Breite und aktuelle Scrollposition.
  const [moreRight, setMoreRight] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setMoreRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
    // Der ResizeObserver meldet sich nach observe() einmal von selbst – das
    // ersetzt die Erstmessung; Größenänderungen von Container und Inhalt
    // (Portanzahl, Drehung des Geräts) laufen über denselben Weg.
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    el.addEventListener('scroll', measure, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [groups]);

  return (
    <Box>
      <Box sx={{ position: 'relative' }}>
        <Box
          ref={scrollRef}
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
                      reveal={revealId === p.id}
                      onClick={onPortClick}
                    />
                  ))}
                </Box>
              ))}
            </Box>
          ))}
        </Box>
        {/* Weicher Verlauf am rechten Rand: Rasterfläche → transparent, damit
            angeschnittene Kacheln als „geht weiter" lesbar sind. Liegt außerhalb
            des Scrollbereichs, sonst würde er mitscrollen. */}
        <Box
          aria-hidden
          sx={(t) => ({
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            width: 56,
            pointerEvents: 'none',
            // Eckenradius des Rasters auf der rechten Seite nachziehen.
            borderRadius: 2,
            borderTopLeftRadius: 0,
            borderBottomLeftRadius: 0,
            background: `linear-gradient(to right, transparent, ${t.palette.surfaces.portGrid})`,
            opacity: moreRight ? 1 : 0,
            transition: 'opacity .2s',
            '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
            displayPrint: 'none',
          })}
        />
      </Box>
      {moreRight && (
        <Typography
          variant="caption"
          component="p"
          sx={{ color: 'text.secondary', textAlign: 'right', mt: 0.5, mb: 0, displayPrint: 'none' }}
        >
          → wischen für weitere Ports
        </Typography>
      )}
    </Box>
  );
}
