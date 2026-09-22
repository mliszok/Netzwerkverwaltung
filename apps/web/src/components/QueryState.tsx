import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, AlertTitle, Button, Stack } from '@mui/material';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import RefreshIcon from '@mui/icons-material/Refresh';
import { errorMessage, isNotFoundError } from '../lib/format';
import { EmptyState } from './EmptyState';
import { PageSkeleton } from './PageSkeleton';

/** Teilmenge eines UseQueryResult, die QueryState benötigt (auch von Hand befüllbar). */
export interface QueryLike<T = unknown> {
  data?: T;
  isLoading?: boolean;
  isPending?: boolean;
  isError: boolean;
  error: unknown;
  refetch?: () => unknown;
  isFetching?: boolean;
}

export interface QueryStateProps<T> {
  /** Ergebnis von useQuery (bevorzugt) … */
  query?: QueryLike<T>;
  /** … oder die Zustände einzeln (z. B. bei mehreren zusammengeführten Queries). */
  isLoading?: boolean;
  isError?: boolean;
  error?: unknown;
  /** Erneut-versuchen-Aktion, falls nicht über `query.refetch` verfügbar. */
  onRetry?: () => unknown;
  /** Ziel des „Zurück"-Links in der 404-Ansicht (z. B. '/racks'). */
  backTo?: string;
  /** Beschriftung des „Zurück"-Links (z. B. 'Zurück zur Rack-Liste'). */
  backLabel?: string;
  /** Titel der 404-Ansicht (Standard „Nicht gefunden"). */
  notFoundTitle?: string;
  /** Erklärtext der 404-Ansicht. */
  notFoundDescription?: string;
  /** Eigenes Ladeskelett; Standard: PageSkeleton. `null` = nichts anzeigen. */
  skeleton?: ReactNode;
  /** Kompakt (kein Seitenskelett, nur kleiner Platzhalter) – für eingebettete Bereiche. */
  inline?: boolean;
  /**
   * Inhalt: entweder fertige Elemente oder eine Render-Funktion, die erst mit
   * geladenen Daten aufgerufen wird (`(data) => …`, typsicher, kein `data!`).
   */
  children: ReactNode | ((data: T) => ReactNode);
}

/**
 * Einheitliche Lade-/Fehler-/404-Behandlung für Datenseiten.
 *
 *   const q = useDetail<Rack>(queryKeys.racks.detail(id), `/racks/${id}`);
 *   return (
 *     <QueryState query={q} backTo="/racks" backLabel="Zurück zu den Racks">
 *       {(rack) => <RackView rack={rack} />}
 *     </QueryState>
 *   );
 *
 * - lädt → PageSkeleton (oder `skeleton`)
 * - 404  → „Nicht gefunden" mit Link zurück zur Liste
 * - Fehler → Alert mit `errorMessage(error)` und „Erneut versuchen"
 */
export function QueryState<T>({
  query,
  isLoading,
  isError,
  error,
  onRetry,
  backTo,
  backLabel,
  notFoundTitle,
  notFoundDescription,
  skeleton,
  inline = false,
  children,
}: QueryStateProps<T>) {
  const renderFn = typeof children === 'function';
  const failed = query ? query.isError : !!isError;
  const err = query ? query.error : error;
  // Render-Funktionen brauchen Daten: solange keine da sind (auch bei `enabled: false`
  // oder isPending ohne isFetching), weiter das Skelett zeigen.
  const loading = query ? (query.isLoading ?? false) || (renderFn && !failed && query.data === undefined) : !!isLoading;
  const retry = onRetry ?? query?.refetch;

  if (loading) {
    if (skeleton !== undefined) return <>{skeleton}</>;
    return inline ? <PageSkeleton cards={1} rows={3} /> : <PageSkeleton />;
  }

  if (failed) {
    if (isNotFoundError(err)) {
      return (
        <EmptyState
          icon={<SearchOffIcon fontSize="inherit" />}
          title={notFoundTitle ?? 'Nicht gefunden'}
          description={
            notFoundDescription ??
            'Das Objekt existiert nicht (mehr), gehört zu einem anderen Mandanten oder der Link ist fehlerhaft.'
          }
          action={
            backTo ? (
              <Button variant="contained" component={RouterLink} to={backTo}>
                {backLabel ?? 'Zurück zur Liste'}
              </Button>
            ) : (
              <Button variant="contained" component={RouterLink} to="/">
                Zum Dashboard
              </Button>
            )
          }
        />
      );
    }
    return (
      <Alert
        severity="error"
        sx={{ my: inline ? 1 : 2 }}
        action={
          <Stack direction="row" spacing={1}>
            {retry && (
              <Button color="inherit" size="small" startIcon={<RefreshIcon />} onClick={() => retry()}>
                Erneut versuchen
              </Button>
            )}
            {backTo && (
              <Button color="inherit" size="small" component={RouterLink} to={backTo}>
                {backLabel ?? 'Zurück'}
              </Button>
            )}
          </Stack>
        }
      >
        <AlertTitle>Daten konnten nicht geladen werden</AlertTitle>
        {errorMessage(err)}
      </Alert>
    );
  }

  if (renderFn) return <>{(children as (data: T) => ReactNode)(query!.data as T)}</>;
  return <>{children}</>;
}
