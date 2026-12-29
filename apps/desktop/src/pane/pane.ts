import { invoke } from '@tauri-apps/api/core';

export interface PaneOpener {
  open(destination: string): Promise<void>;
  close(): Promise<void>;
}

export async function openPane(url: string): Promise<void> {
  await invoke('open_pane', { url });
}

export async function closePane(): Promise<void> {
  await invoke('close_pane');
}

export async function requestPaneHandoff(
  baseUrl: string,
  token: string,
  destination: string,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<string> {
  const res = await fetchFn(`${baseUrl}/api/v1/pane/handoff`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ destination }),
  });

  if (!res.ok) {
    throw new Error(`Failed to mint pane handoff: ${res.status}`);
  }

  const data = (await res.json()) as { success: boolean; url: string };
  return data.url;
}
