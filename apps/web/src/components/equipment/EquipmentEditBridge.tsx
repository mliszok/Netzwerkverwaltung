import { Alert, Button, Typography } from '@mui/material';
import { useEquipmentDetail } from './queries';
import { EquipmentForm } from './EquipmentForm';
import { FormDialog } from '../FormDialog';
export function EquipmentEditBridge({ id, onClose }: { id: number; onClose: () => void }) {
  const q = useEquipmentDetail(id);
  return q.data ? (
    <EquipmentForm value={q.data} onClose={onClose} onSaved={() => undefined} />
  ) : (
    <FormDialog open title="Gerätedaten laden" hideSubmit onCancel={onClose} onSubmit={() => undefined}>
      {q.isError ? (
        <Alert severity="error">
          Gerätedaten konnten nicht geladen werden.<Button onClick={() => void q.refetch()}>Erneut versuchen</Button>
        </Alert>
      ) : (
        <Typography>Gerätedaten werden geladen …</Typography>
      )}
    </FormDialog>
  );
}
