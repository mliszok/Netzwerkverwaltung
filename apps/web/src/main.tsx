import React from 'react';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
// Schrift Inter lokal mitliefern (kein externer Font-Dienst im internen LAN).
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import App from './App';
import { queryScope } from './api/queryScope';
import { errorMessage, errorStatus } from './lib/format';
import { toast } from './lib/toast';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      queryKeyHashFn: queryScope.hash,
      // Volllisten (Räume, VLANs, Switches …) werden von vielen Seiten geteilt –
      // 30 s ohne Refetch beim Mount; Mutationen invalidieren gezielt.
      staleTime: 30_000,
      // 4xx (404 gelöschtes Objekt, 403) nicht wiederholen, sonst bleibt das
      // Skelett sekundenlang stehen, bevor QueryState „Nicht gefunden" zeigt.
      retry: (failureCount, error) => {
        const status = errorStatus(error);
        if (status !== undefined && status >= 400 && status < 500) return false;
        return failureCount < 2;
      },
    },
  },
  // Ein Feedback-Kanal: Mutationen ohne eigenes onError melden 4xx-Fehler als Toast
  // (5xx/Netzwerkfehler toastet bereits der Axios-Interceptor, 401 leitet zum Login).
  // Seiten mit Inline-Anzeige setzen ein eigenes onError und überschreiben damit lokal.
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (mutation.options.onError) return;
      const status = errorStatus(error);
      if (status === undefined || status >= 500 || status === 401) return;
      toast.error(errorMessage(error));
    },
  }),
});

queryScope.attach(queryClient);

const router = createBrowserRouter([{ path: '*', element: <App /> }]);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
);
