/** Vite replaces this env; bare test runners keep checks enabled. */
export function checking(): boolean {
  const env = (import.meta as { env?: { DEV?: boolean; PROD?: boolean } }).env;
  return env === undefined || (env.DEV !== false && env.PROD !== true);
}

export const hairlineWidth = 1;
