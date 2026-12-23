import type { Chart, Job, Library } from './types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(detail?.detail ?? `The server answered ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export const api = {
  library: () => request<Library>('/api/songs'),
  chart: (id: string) => request<Chart>(`/api/songs/${id}`),
  addSong(file: File) {
    const form = new FormData();
    form.append('file', file);
    return request<Job>('/api/songs', { method: 'POST', body: form });
  },
  analyzeAgain: (id: string) => request<Job>(`/api/songs/${id}/analysis`, { method: 'POST' }),
  deleteSong: (id: string) => request<unknown>(`/api/songs/${id}`, { method: 'DELETE' }),
  /** The recording of one instrument, already slowed to the speed asked for. */
  async audio(id: string, track: string, speed: number): Promise<ArrayBuffer> {
    const response = await fetch(`/api/songs/${id}/audio/${track}?speed=${speed}`);
    if (!response.ok) throw new Error('The audio for this song could not be loaded');
    return response.arrayBuffer();
  },
};
