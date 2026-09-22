import { Accordion, AccordionDetails, AccordionSummary, Box, Chip, Stack, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import releaseNotes from '../release-notes.json';
import { APP_VERSION } from '../version';
import { PageHeader } from '../components/PageHeader';
import { formatDate } from '../lib/format';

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

/** Versionshistorie (Release Notes) – nicht zu verwechseln mit dem Änderungsprotokoll unter „Änderungen". */
export function ReleaseNotes() {
  const releases = releaseNotes.releases as Release[];
  return (
    <Box sx={{ maxWidth: 900 }}>
      <PageHeader
        title="Versionshistorie"
        subtitle="Alle wichtigen Neuerungen, Korrekturen und Sicherheitshinweise nach Version."
        meta={<Chip size="small" variant="outlined" label={`Installiert: ${APP_VERSION}`} />}
      />
      <Stack spacing={1.5}>
        {releases.map((release) => {
          const current = release.version === APP_VERSION;
          const historic = release.version.startsWith('historisch');
          return (
            <Accordion key={release.version} defaultExpanded={current} disableGutters>
              <AccordionSummary expandIcon={<ExpandMoreIcon />} aria-controls={`release-${release.version}`}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1}
                  sx={{
                    alignItems: { sm: 'center' },
                  }}
                >
                  <Typography
                    sx={{
                      fontWeight: 700,
                    }}
                  >
                    {historic ? release.title : `Version ${release.version}`}
                  </Typography>
                  {current && <Chip size="small" color="primary" label="Installiert" />}
                  {!historic && (
                    <Typography
                      variant="body2"
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      {release.title} · {formatDate(`${release.date}T00:00:00`)}
                    </Typography>
                  )}
                </Stack>
              </AccordionSummary>
              <AccordionDetails id={`release-${release.version}`}>
                {sections.map(({ key, label }) => {
                  const items = release[key];
                  if (!items?.length) return null;
                  return (
                    <Box key={key} sx={{ mb: 2, '&:last-child': { mb: 0 } }}>
                      <Typography variant="subtitle2">{label}</Typography>
                      <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 2.5 }}>
                        {items.map((item) => (
                          <li key={item}>
                            <Typography variant="body2">{item}</Typography>
                          </li>
                        ))}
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
