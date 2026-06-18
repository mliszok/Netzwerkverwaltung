import { Box, TableCell, TableRow } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';

/**
 * Klappbare Gruppen-Kopfzeile für Tabellen-Listen (Standort/Etage).
 * level 0 = Standort (kräftiger, mit 🏢), level 1 = Etage (eingerückt).
 */
export function GroupRow({
  colSpan, label, count, open, level, onToggle,
}: {
  colSpan: number;
  label: string;
  count: number;
  open: boolean;
  level: 0 | 1;
  onToggle: () => void;
}) {
  const isSite = level === 0;
  return (
    <TableRow hover sx={{ cursor: 'pointer' }} onClick={onToggle}>
      <TableCell
        colSpan={colSpan}
        sx={{
          bgcolor: isSite ? 'action.selected' : 'action.hover',
          fontWeight: isSite ? 700 : 600,
          pl: isSite ? 2 : 5,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          {open ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
          {isSite ? `🏢 ${label}` : label} ({count})
        </Box>
      </TableCell>
    </TableRow>
  );
}
