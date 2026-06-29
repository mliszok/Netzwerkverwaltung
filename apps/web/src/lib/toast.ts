// Imperatives Toast-API, das auch außerhalb des React-Baums (z.B. in react-query-
// Callbacks) nutzbar ist. Der ToastProvider registriert beim Mounten den Handler.

export type ToastSeverity = 'success' | 'error' | 'info' | 'warning';
export type ToastHandler = (message: string, severity: ToastSeverity) => void;

let handler: ToastHandler | null = null;

export function setToastHandler(fn: ToastHandler | null): void {
  handler = fn;
}

export const toast = {
  show: (message: string, severity: ToastSeverity = 'info') => handler?.(message, severity),
  success: (message: string) => handler?.(message, 'success'),
  error: (message: string) => handler?.(message, 'error'),
  info: (message: string) => handler?.(message, 'info'),
  warning: (message: string) => handler?.(message, 'warning'),
};
