import { useState } from 'react';
import { useUrlFilters } from '../lib/useUrlFilters';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Box, Button, Chip, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EquipmentForm } from '../components/equipment/EquipmentForm';
import { EquipmentIcon } from '../components/equipment/EquipmentIcon';
import { useEquipment, useEquipmentTypes } from '../components/equipment/queries';
import { useRole } from '../lib/useRole';
import { downloadExport } from '../lib/download';
import { toast } from '../lib/toast';
import { errorMessage } from '../lib/format';
export function Equipment() {
  const q = useEquipment(),
    types = useEquipmentTypes(),
    { canWrite } = useRole(),
    navigate = useNavigate();
  const [create, setCreate] = useState(false);
  const [filters, updateFilters] = useUrlFilters('nv_list_equipment', { q: '', type: '' });
  const { q: search, type: typeId } = filters;
  const setSearch = (q: string) => updateFilters({ q }, true);
  const setTypeId = (type: string) => updateFilters({ type });
  return (
    <Box>
      <PageHeader
        title="Infrastruktur & Inventar"
        subtitle="Ein gemeinsamer Bestand für Netzwerk, Stromversorgung, KVM, Konsole und weitere Geräte"
        actionItems={[
          ...(canWrite
            ? [{ key: 'create', label: 'Gerät hinzufügen', primary: true, onClick: () => setCreate(true) }]
            : []),
          ...['csv', 'xlsx'].map((format) => ({
            key: 'export-' + format,
            label: `Inventar als ${format.toUpperCase()} exportieren`,
            onClick: () =>
              void downloadExport(
                `/equipment/export?format=${format}${typeId ? '&typeId=' + typeId : ''}`,
                `infrastruktur.${format}`,
              ).catch((e) => toast.error(errorMessage(e))),
          })),
        ]}
      />
      <Stack spacing={2}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            label="Infrastruktur durchsuchen"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <TextField
            select
            label="Gerätetyp filtern"
            value={typeId}
            onChange={(e) => setTypeId(e.target.value)}
            sx={{ minWidth: 240 }}
          >
            <MenuItem value="">Alle Gerätetypen</MenuItem>
            {types.data?.map((t) => (
              <MenuItem key={t.id} value={String(t.id)}>
                {t.name}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
        <QueryState query={q}>
          {(items) => {
            const filtered = items.filter(
              (e) =>
                (!typeId || e.typeId === Number(typeId)) &&
                `${e.name} ${e.type.name} ${JSON.stringify(e.values)} ${e.room?.name ?? ''}`
                  .toLowerCase()
                  .includes(search.toLowerCase()),
            );
            return (
              <Stack spacing={1}>
                {!filtered.length && <Typography>Keine passenden Geräte.</Typography>}
                {filtered.map((e) => (
                  <Paper key={e.id} variant="outlined" sx={{ p: 2 }}>
                    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                      <EquipmentIcon icon={e.type.icon} color={e.type.color} />
                      <Box sx={{ flex: '1 1 160px', minWidth: 0 }}>
                        <Button
                          component={RouterLink}
                          to={`/equipment/${e.id}`}
                          sx={{ textTransform: 'none', justifyContent: 'start', overflowWrap: 'anywhere' }}
                        >
                          {e.name}
                        </Button>
                        <Typography variant="body2" color="text.secondary">
                          {[
                            e.room?.floor?.building.site.name,
                            e.room?.floor?.building.name,
                            e.room?.floor?.name,
                            e.room?.name,
                          ]
                            .filter(Boolean)
                            .join(' / ') || 'Ohne Raumzuordnung'}
                        </Typography>
                      </Box>
                      <Chip size="small" label={e.type.name} />
                      <Chip size="small" label={String(e.values.status ?? 'Aktiv')} />
                      <Button component={RouterLink} to={`/equipment/${e.id}`}>
                        Öffnen
                      </Button>
                    </Stack>
                  </Paper>
                ))}
              </Stack>
            );
          }}
        </QueryState>
      </Stack>
      {create && (
        <EquipmentForm value={null} onClose={() => setCreate(false)} onSaved={(e) => navigate(`/equipment/${e.id}`)} />
      )}
    </Box>
  );
}
