import { useState } from 'react';
import { Button, Menu, MenuItem } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import { downloadExport } from '../lib/download';

const FORMATS: { ext: string; label: string }[] = [
  { ext: 'csv', label: 'CSV' },
  { ext: 'xlsx', label: 'Excel (XLSX)' },
  { ext: 'pdf', label: 'PDF' },
];

/**
 * Export-Button mit Format-Auswahl. `basePath` ist der Export-Endpunkt ohne
 * Format (z. B. /export/connections), `baseName` der Dateiname ohne Endung.
 */
export function ExportMenu({ basePath, baseName, label = 'Export' }: {
  basePath: string;
  baseName: string;
  label?: string;
}) {
  const [anchor, setAnchor] = useState<null | HTMLElement>(null);
  const [busy, setBusy] = useState(false);

  const handle = async (ext: string) => {
    setAnchor(null);
    setBusy(true);
    try {
      const sep = basePath.includes('?') ? '&' : '?';
      await downloadExport(`${basePath}${sep}format=${ext}`, `${baseName}.${ext}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        size="small"
        variant="outlined"
        startIcon={<DownloadIcon />}
        disabled={busy}
        onClick={(e) => setAnchor(e.currentTarget)}
      >
        {label}
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {FORMATS.map((f) => (
          <MenuItem key={f.ext} onClick={() => handle(f.ext)}>{f.label}</MenuItem>
        ))}
      </Menu>
    </>
  );
}
