import type {
  EventDetail,
  EventRecord,
  IncomingWebhookInput,
} from '../types/webhook';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(
      `API ${response.status} ${response.statusText}${text ? `: ${text}` : ''}`,
    );
  }

  return (await response.json()) as T;
}

export function listEvents(limit = 100, offset = 0): Promise<EventRecord[]> {
  return request<EventRecord[]>(
    `/operations/events?limit=${limit}&offset=${offset}`,
  );
}

export function getEventDetail(eventId: string): Promise<EventDetail> {
  return request<EventDetail>(
    `/operations/events/${encodeURIComponent(eventId)}`,
  );
}

export function retryEvent(eventId: string): Promise<{ queued: boolean }> {
  return request<{ queued: boolean }>(
    `/operations/events/${encodeURIComponent(eventId)}/retry`,
    { method: 'POST' },
  );
}

export function sendWebhook(
  input: IncomingWebhookInput,
): Promise<{ status: string; eventId: string }> {
  return request<{ status: string; eventId: string }>('/webhooks', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
