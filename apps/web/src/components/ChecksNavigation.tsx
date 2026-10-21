import { Tab, Tabs } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

/** Bestehende URLs und seitenbezogene Filter bleiben erhalten. */
export function ChecksNavigation({ current }: { current: 'consistency' | 'documentation' }) {
  return (
    <Tabs
      value={current}
      aria-label="Prüfungen"
      variant="scrollable"
      scrollButtons="auto"
      sx={{ mb: 2, borderBottom: 1, borderColor: 'divider', displayPrint: 'none' }}
    >
      <Tab value="consistency" label="Technische Konsistenz" component={RouterLink} to="/consistency" />
      <Tab value="documentation" label="Dokumentationsstand" component={RouterLink} to="/documentation" />
    </Tabs>
  );
}
