import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/format';

export function usePlanPreview(id: number) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ id: number; attempt: number; url: string; error: string }>();
  useEffect(() => {
    let live = true,
      url: string | undefined;
    const controller = new AbortController();
    void api
      .get<Blob>(`/floor-plans/${id}/preview`, { responseType: 'blob', signal: controller.signal })
      .then((res) => {
        if (live) {
          url = URL.createObjectURL(res.data);
          setLoaded({ id, attempt, url, error: '' });
        }
      })
      .catch((e) => {
        if (live) setLoaded({ id, attempt, url: '', error: errorMessage(e) });
      });
    return () => {
      live = false;
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, attempt]);
  return {
    url: loaded?.id === id && loaded.attempt === attempt ? loaded.url : '',
    error: loaded?.id === id && loaded.attempt === attempt ? loaded.error : '',
    retry: () => setAttempt((a) => a + 1),
  };
}
