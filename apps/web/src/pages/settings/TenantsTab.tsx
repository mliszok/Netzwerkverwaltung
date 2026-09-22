import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Box,
  Button,
  Card,
  CardContent,
  IconButton,
  Stack,
  Switch,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import { api } from '../../api/client';
import { queryKeys, useTenants } from '../../api/queries';
import { useTenant } from '../../store/tenant';
import { useCrudDialog } from '../../lib/useCrudDialog';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import { FormDialog } from '../../components/FormDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ScrollTable } from '../../components/ScrollTable';
import { QueryState } from '../../components/QueryState';
import { EmptyState } from '../../components/EmptyState';
import type { Tenant } from '../../types';

interface TenantForm {
  name: string;
}

/** Tab „Mandanten" (Admin): anlegen, umbenennen, löschen, Patchplanung freischalten. */
export default function TenantsTab() {
  const qc = useQueryClient();
  const reloadStore = useTenant((s) => s.load);
  const q = useTenants();

  const crud = useCrudDialog<Tenant, TenantForm>({
    endpoint: '/tenants',
    invalidate: [queryKeys.tenants.all],
    empty: { name: '' },
    toForm: (t) => ({ name: t.name }),
    toPayload: (f) => ({ name: f.name }),
    validate: (f) => (!f.name.trim() ? 'Name ist erforderlich.' : null),
    entityLabel: 'Mandant',
    // Mandantenumschalter im Layout mit aktualisieren.
    onSaved: () => {
      void reloadStore();
    },
    onDeleted: () => {
      void reloadStore();
    },
  });
  const { form, patch } = crud;

  const toggleFeature = useMutation({
    mutationFn: async (v: { id: number; patchPlanningEnabled: boolean }) => {
      await api.patch(`/tenants/${v.id}`, { patchPlanningEnabled: v.patchPlanningEnabled });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.tenants.all });
      await reloadStore();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const dataCount = (t: Tenant) => {
    const c = t._count;
    if (!c) return 0;
    return c.sites + c.racks + c.switches + c.vlans + c.patchPanels + c.outlets + c.devices;
  };

  return (
    <Box>
      <Stack
        direction="row"
        sx={{
          alignItems: 'center',
          mb: 2,
        }}
      >
        <Typography variant="h6" component="h2">
          Mandanten
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => crud.open()}>
          Neuer Mandant
        </Button>
      </Stack>
      <Card>
        <CardContent>
          <QueryState query={q} inline>
            {(tenants) =>
              tenants.length === 0 ? (
                <EmptyState
                  compact
                  title="Keine Mandanten"
                  action={
                    <Button startIcon={<AddIcon />} onClick={() => crud.open()}>
                      Neuer Mandant
                    </Button>
                  }
                />
              ) : (
                <ScrollTable size="small" aria-label="Mandanten">
                  <TableHead>
                    <TableRow>
                      <TableCell>Name</TableCell>
                      <TableCell align="right">Objekte</TableCell>
                      <TableCell align="right">Benutzer</TableCell>
                      <TableCell align="center">Patchplanung</TableCell>
                      <TableCell align="right">Aktionen</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {tenants.map((t) => (
                      <TableRow key={t.id} hover>
                        <TableCell>{t.name}</TableCell>
                        <TableCell align="right">{dataCount(t)}</TableCell>
                        <TableCell align="right">{t._count?.users ?? 0}</TableCell>
                        <TableCell align="center">
                          <Tooltip title="Optionales Tool Patchplanung für diesen Mandanten aktivieren">
                            <Switch
                              size="small"
                              checked={t.patchPlanningEnabled}
                              disabled={toggleFeature.isPending}
                              onChange={(e) =>
                                toggleFeature.mutate({ id: t.id, patchPlanningEnabled: e.target.checked })
                              }
                              slotProps={{
                                input: { 'aria-label': `Patchplanung für ${t.name}` },
                              }}
                            />
                          </Tooltip>
                        </TableCell>
                        <TableCell align="right">
                          <Tooltip title="Umbenennen">
                            <IconButton
                              size="small"
                              aria-label={`Mandant ${t.name} umbenennen`}
                              onClick={() => crud.openEdit(t)}
                            >
                              <EditIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Löschen">
                            <IconButton
                              size="small"
                              color="error"
                              aria-label={`Mandant ${t.name} löschen`}
                              onClick={() => crud.askRemove(t)}
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </ScrollTable>
              )
            }
          </QueryState>
        </CardContent>
      </Card>

      <FormDialog {...crud.dialogProps} title={crud.isEdit ? 'Mandant umbenennen' : 'Neuer Mandant'}>
        <TextField
          label="Name"
          value={form.name}
          required
          fullWidth
          // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
          autoFocus
          sx={{ mt: 1 }}
          onChange={(e) => patch({ name: e.target.value })}
        />
      </FormDialog>

      <ConfirmDialog
        {...crud.confirmProps}
        title="Mandant löschen"
        confirmLabel="Löschen"
        message={
          crud.toDelete
            ? `Mandant „${crud.toDelete.name}" wirklich löschen? Das ist nur möglich, wenn er keine Daten mehr enthält.`
            : ''
        }
      />
    </Box>
  );
}
