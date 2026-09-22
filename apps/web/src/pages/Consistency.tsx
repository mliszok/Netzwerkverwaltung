import { useMemo } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Stack,
} from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useConsistency } from '../api/queries';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { labelConsistencyType } from '../lib/labels';

export function Consistency() {
  const q = useConsistency();

  // Zusammenfassung je Hinweistyp (Chips über der Liste).
  const summary = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of q.data?.issues ?? []) m.set(i.type, (m.get(i.type) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [q.data]);

  return (
    <Box>
      <PageHeader
        title="Konsistenzprüfung"
        subtitle="Dokumentationslücken und Widersprüche – jeder Hinweis führt zum betroffenen Objekt."
        actions={
          <Button startIcon={<RefreshIcon />} onClick={() => q.refetch()} disabled={q.isFetching}>
            {q.isFetching ? 'Prüfe …' : 'Erneut prüfen'}
          </Button>
        }
      />
      <Card>
        <CardContent>
          <QueryState query={q}>
            {(data) =>
              data.count === 0 ? (
                <EmptyState
                  icon={<CheckCircleOutlineIcon fontSize="inherit" color="success" />}
                  title="Keine Dokumentationsfehler gefunden"
                  description="Alle geprüften Ports, Datendosen und Geräte sind vollständig dokumentiert."
                />
              ) : (
                <>
                  <Alert severity="warning" sx={{ mb: 1 }}>
                    {data.count} Hinweise gefunden
                  </Alert>
                  <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    sx={{
                      flexWrap: 'wrap',
                      mb: 1,
                    }}
                  >
                    {summary.map(([type, n]) => (
                      <Chip key={type} size="small" variant="outlined" label={`${labelConsistencyType(type)}: ${n}`} />
                    ))}
                  </Stack>
                  <List dense aria-label="Hinweise">
                    {data.issues.map((iss, i) => (
                      <ListItem key={i} disablePadding>
                        {iss.link ? (
                          <ListItemButton component={RouterLink} to={iss.link}>
                            <Chip
                              size="small"
                              label={labelConsistencyType(iss.type)}
                              color="warning"
                              variant="outlined"
                              sx={{ mr: 1.5 }}
                            />
                            <ListItemText primary={iss.message} />
                          </ListItemButton>
                        ) : (
                          <ListItemButton disabled>
                            <Chip
                              size="small"
                              label={labelConsistencyType(iss.type)}
                              color="warning"
                              variant="outlined"
                              sx={{ mr: 1.5 }}
                            />
                            <ListItemText primary={iss.message} />
                          </ListItemButton>
                        )}
                      </ListItem>
                    ))}
                  </List>
                </>
              )
            }
          </QueryState>
        </CardContent>
      </Card>
    </Box>
  );
}
