import { ButtonBase, TableCell, TableRow, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import PlaceIcon from '@mui/icons-material/Place';
import LayersIcon from '@mui/icons-material/Layers';
import MeetingRoomIcon from '@mui/icons-material/MeetingRoom';

/**
 * Klappbare Gruppen-Kopfzeile für Tabellen-Listen (Standort/Etage/Raum).
 * level 0 = Standort, level 1 = Etage, level 2 = Raum; jeweils stärker eingerückt.
 * Die Zeile ist eine echte Schaltfläche (Tastatur, `aria-expanded`).
 */
export function GroupRow({
  colSpan,
  label,
  count,
  open,
  level,
  onToggle,
}: {
  colSpan: number;
  label: string;
  count: number;
  open: boolean;
  level: 0 | 1 | 2;
  onToggle: () => void;
}) {
  const isSite = level === 0;
  return (
    <TableRow hover>
      <TableCell colSpan={colSpan} sx={{ p: 0, bgcolor: isSite ? 'action.selected' : 'action.hover' }}>
        <ButtonBase
          onClick={onToggle}
          aria-expanded={open}
          aria-label={`${isSite ? 'Standort' : level === 1 ? 'Etage' : 'Raum'} ${label}, ${count} Einträge, ${open ? 'einklappen' : 'ausklappen'}`}
          sx={{
            width: '100%',
            justifyContent: 'flex-start',
            gap: 0.5,
            py: 0.75,
            pr: 2,
            pl: 2 + level * 3,
            textAlign: 'left',
            '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
          }}
        >
          {open ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
          {isSite ? (
            <PlaceIcon fontSize="small" color="action" aria-hidden />
          ) : level === 1 ? (
            <LayersIcon fontSize="small" color="disabled" aria-hidden />
          ) : (
            <MeetingRoomIcon fontSize="small" color="disabled" aria-hidden />
          )}
          <Typography component="span" variant="body2" sx={{ fontWeight: isSite ? 700 : level === 1 ? 600 : 500 }}>
            {label}
          </Typography>
          <Typography
            component="span"
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            ({count})
          </Typography>
        </ButtonBase>
      </TableCell>
    </TableRow>
  );
}
