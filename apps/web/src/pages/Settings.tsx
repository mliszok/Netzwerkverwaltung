import { lazy, Suspense, useMemo } from 'react';
import type { JSX } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Tab, Tabs } from '@mui/material';
import { useRole } from '../lib/useRole';
import { PageHeader } from '../components/PageHeader';
import { PageSkeleton } from '../components/PageSkeleton';

// Jeder Tab ist ein eigener Chunk – Nicht-Admins laden nur „Mein Konto".
const AccountTab = lazy(() => import('./settings/AccountTab'));
const UsersTab = lazy(() => import('./settings/UsersTab'));
const TenantsTab = lazy(() => import('./settings/TenantsTab'));
const SnmpDefaultTab = lazy(() => import('./settings/SnmpDefaultTab'));
const BackupTab = lazy(() => import('./settings/BackupTab'));
const AuditRetentionTab = lazy(() => import('./settings/AuditRetentionTab'));
const OperationsTab = lazy(() => import('./settings/OperationsTab'));
const SystemUpdateTab = lazy(() => import('./settings/SystemUpdateTab'));
const IntegrationsTab = lazy(() => import('./settings/IntegrationsTab'));
const EquipmentTypesTab = lazy(() => import('./settings/EquipmentTypesTab'));
const ChangeApprovalTab = lazy(() => import('./settings/ChangeApprovalTab'));

/** Tab-Kennungen in der URL (`?tab=<name>`), stabil statt numerischem Index. */
export type SettingsTabKey = 'account' | 'users' | 'tenants' | 'snmp' | 'backup' | 'audit' | 'operations' | 'updates' | 'integrations' | 'equipment-types' | 'change-approval';

const TABS: { key: SettingsTabKey; label: string; adminOnly: boolean; render: () => JSX.Element }[] = [
  { key: 'account', label: 'Mein Konto', adminOnly: false, render: () => <AccountTab /> },
  { key: 'users', label: 'Benutzer', adminOnly: true, render: () => <UsersTab /> },
  { key: 'tenants', label: 'Mandanten', adminOnly: true, render: () => <TenantsTab /> },
  { key: 'equipment-types', label: 'Gerätetypen', adminOnly: true, render: () => <EquipmentTypesTab /> },
  { key: 'snmp', label: 'SNMP', adminOnly: true, render: () => <SnmpDefaultTab /> },
  { key: 'integrations', label: 'Integrationen', adminOnly: true, render: () => <IntegrationsTab /> },
  { key: 'backup', label: 'Sicherung', adminOnly: true, render: () => <BackupTab /> },
  { key: 'audit', label: 'Audit', adminOnly: true, render: () => <AuditRetentionTab /> },
  { key: 'operations', label: 'Betrieb', adminOnly: true, render: () => <OperationsTab /> },
  { key: 'updates', label: 'Updates', adminOnly: true, render: () => <SystemUpdateTab /> },
  { key: 'change-approval', label: 'Freigaben', adminOnly: true, render: () => <ChangeApprovalTab /> },
];

/**
 * Einstellungen: Tabs mit der Kennung in der URL (`/settings?tab=updates`), damit
 * Deep-Links (z. B. aus dem Update-Hinweis) und die Zurück-Navigation funktionieren.
 */
export function Settings() {
  const { isAdmin } = useRole();
  const [params, setParams] = useSearchParams();

  const visible = useMemo(() => TABS.filter((t) => !t.adminOnly || isAdmin), [isAdmin]);
  const requested = params.get('tab');
  const current = visible.find((t) => t.key === requested) ?? visible[0];

  const select = (key: SettingsTabKey) => {
    setParams(
      (p) => {
        if (key === 'account') p.delete('tab');
        else p.set('tab', key);
        return p;
      },
      { replace: true },
    );
  };

  return (
    <Box>
      <PageHeader title="Einstellungen" />
      <Tabs
        value={current.key}
        onChange={(_, v: SettingsTabKey) => select(v)}
        variant="scrollable"
        scrollButtons="auto"
        sx={{ mb: 3 }}
        aria-label="Einstellungsbereiche"
      >
        {visible.map((t) => (
          <Tab
            key={t.key}
            value={t.key}
            label={t.label}
            id={`settings-tab-${t.key}`}
            aria-controls={`settings-panel-${t.key}`}
          />
        ))}
      </Tabs>
      <Box role="tabpanel" id={`settings-panel-${current.key}`} aria-labelledby={`settings-tab-${current.key}`}>
        <Suspense fallback={<PageSkeleton cards={1} rows={4} />}>{current.render()}</Suspense>
      </Box>
    </Box>
  );
}
