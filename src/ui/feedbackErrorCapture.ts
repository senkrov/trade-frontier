const MAX_RECENT_ERRORS = 8;
const MAX_ERROR_ENTRY_LEN = 220;

const recentErrors: string[] = [];
let errorCaptureInstalled = false;

function pushError(prefix: string, detail: string): void {
  const clean = `${prefix}: ${detail.replace(/\s+/g, ' ').trim()}`.slice(0, MAX_ERROR_ENTRY_LEN);
  if (!clean) return;
  if (recentErrors[recentErrors.length - 1] === clean) return;
  recentErrors.push(clean);
  if (recentErrors.length > MAX_RECENT_ERRORS) {
    recentErrors.splice(0, recentErrors.length - MAX_RECENT_ERRORS);
  }
}

export function installFeedbackErrorCapture(): void {
  if (errorCaptureInstalled || typeof window === 'undefined') return;
  errorCaptureInstalled = true;

  window.addEventListener('error', (event) => {
    const msg =
      event.message ||
      (event.error instanceof Error ? event.error.message : 'Script error');
    const loc = event.filename
      ? ` (${event.filename.split('/').pop() ?? ''}:${event.lineno})`
      : '';
    pushError('window.error', `${msg}${loc}`);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    pushError('rejection', msg);
  });

  const origConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      const text = args
        .map((arg) => {
          if (arg instanceof Error) return arg.message;
          if (typeof arg === 'string') return arg;
          try {
            return JSON.stringify(arg);
          } catch {
            return String(arg);
          }
        })
        .join(' ');
      if (text) pushError('console.error', text);
    } catch {
      // Never interfere with console logging
    }
    origConsoleError(...args);
  };
}

export function getRecentClientErrors(): readonly string[] {
  return [...recentErrors];
}
