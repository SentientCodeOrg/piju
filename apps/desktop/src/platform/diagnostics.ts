/** Allow-list, rather than recursive redaction: task content and arbitrary errors never leave. */
export function buildDiagnostics(input: Record<string, unknown>): string {
  const version = typeof input.version === 'string' && /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(input.version) ? input.version : null;
  const localDataBytes = typeof input.localDataBytes === 'number' && Number.isSafeInteger(input.localDataBytes) && input.localDataBytes >= 0 ? input.localDataBytes : null;
  const syncState = ['idle', 'syncing', 'offline', 'parked', 'review', 'signed-out'].includes(String(input.syncState)) ? input.syncState : null;
  const lastSuccessfulSync = typeof input.lastSuccessfulSync === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.lastSuccessfulSync) && Number.isFinite(Date.parse(input.lastSuccessfulSync)) ? input.lastSuccessfulSync : null;
  return JSON.stringify({ version, localDataBytes, syncState, lastSuccessfulSync }, null, 2);
}
