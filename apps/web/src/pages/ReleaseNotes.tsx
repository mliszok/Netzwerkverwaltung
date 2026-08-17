import { Accordion, AccordionDetails, AccordionSummary, Box, Chip, Stack, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import releaseNotes from '../release-notes.json';
import { APP_VERSION } from '../version';

type SectionKey = 'added' | 'changed' | 'fixed' | 'security';
type Release = {
  version: string;
  date: string;
  title: string;
  added?: string[];
  changed?: string[];
  fixed?: string[];
  security?: string[];
};

const sections: { key: SectionKey; label: string }[] = [
  { key: 'added', label: 'Neu' },
  { key: 'changed', label: 'Geändert' },
  { key: 'fixed', label: 'Behoben' },
  { key: 'security', label: 'Sicherheit' },
];

export function ReleaseNotes() {
  const releases = releaseNotes.releases as Release[];
  return (
    <Box sx={{ maxWidth: 900 }}>
      <Typography variant="h5" gutterBottom>Änderungen</Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Alle wichtigen Neuerungen, Korrekturen und Sicherheitshinweise nach Version.
      </Typography>
      <Stack spacing={1.5}>
        {releases.map((release) => {
          const current = release.version === APP_VERSION;
          return (
            <Accordion key={release.version} defaultExpanded={current} disableGutters>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
                  <Typography fontWeight={700}>
                    {release.version.startsWith('historisch') ? release.title : `Version ${release.version}`}
                  </Typography>
                  {current && <Chip size="small" color="primary" label="Installiert" />}
                  {!release.version.startsWith('historisch') && (
                    <Typography variant="body2" color="text.secondary">
                      {release.title} · {new Date(`${release.date}T00:00:00`).toLocaleDateString('de-DE')}
                    </Typography>
                  )}
                </Stack>
              </AccordionSummary>
              <AccordionDetails>
                {sections.map(({ key, label }) => {
                  const items = release[key];
                  if (!items?.length) return null;
                  return (
                    <Box key={key} sx={{ mb: 2, '&:last-child': { mb: 0 } }}>
                      <Typography variant="subtitle2">{label}</Typography>
                      <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 2.5 }}>
                        {items.map((item) => <li key={item}><Typography variant="body2">{item}</Typography></li>)}
                      </Box>
                    </Box>
                  );
                })}
              </AccordionDetails>
            </Accordion>
          );
        })}
      </Stack>
    </Box>
  );
}
