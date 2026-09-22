import { useId, useState } from 'react';
import { Button, Menu, MenuItem } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import { downloadExport } from '../lib/download';
import { errorMessage } from '../lib/format';
import { toast } from '../lib/toast';

const FORMATS: { ext: string; label: string }[] = [
  { ext: 'csv', label: 'CSV' },
  { ext: 'xlsx', label: 'Excel (XLSX)' },
  { ext: 'pdf', label: 'PDF' },
];

/**
 * Export-Button mit Format-Auswahl. `basePath` ist der Export-Endpunkt ohne
 * Format (z. B. /export/connections), `baseName` der Dateiname ohne Endung.
 * Rückmeldungen laufen über den globalen Toast (ein Feedback-Kanal).
 */
export function ExportMenu({
  basePath,
  baseName,
  label = 'Export',
  guard,
  size = 'small',
  variant = 'outlined',
}: {
  basePath: string;
  baseName: string;
  label?: string;
  /** Vor dem Öffnen geprüft: Gibt es eine Meldung zurück, wird der Export blockiert und die Meldung angezeigt. */
  guard?: () => string | null;
  size?: 'small' | 'medium';
  variant?: 'outlined' | 'contained' | 'text';
}) {
  const [anchor, setAnchor] = useState<null | HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const menuId = useId();

  const handle = async (ext: string) => {
    setAnchor(null);
    setBusy(true);
    try {
      const sep = basePath.includes('?') ? '&' : '?';
      await downloadExport(`${basePath}${sep}format=${ext}`, `${baseName}.${ext}`);
    } catch (e) {
      toast.error(`Export fehlgeschlagen: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        size={size}
        variant={variant}
        startIcon={<DownloadIcon />}
        disabled={busy}
        aria-haspopup="menu"
        aria-controls={anchor ? menuId : undefined}
        aria-expanded={anchor ? 'true' : undefined}
        onClick={(e) => {
          const msg = guard?.();
          if (msg) {
            toast.warning(msg);
            return;
          }
          setAnchor(e.currentTarget);
        }}
      >
        {busy ? 'Wird erstellt…' : label}
      </Button>
      <Menu id={menuId} anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {FORMATS.map((f) => (
          <MenuItem key={f.ext} onClick={() => handle(f.ext)}>
            {f.label}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
