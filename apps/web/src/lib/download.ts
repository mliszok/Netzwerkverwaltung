import { api } from '../api/client';

/**
 * Lädt eine Datei über die API (inkl. Auth- und Mandanten-Header aus dem
 * Axios-Interceptor) und stößt im Browser den Download an.
 */
export async function downloadExport(path: string, filename: string) {
  const res = await api.get(path, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
