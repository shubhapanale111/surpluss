export type EventStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface WebhookPayloadData {
  orderId?: string;
  customerId?: string;
  simulate?: string;
  [key: string]: unknown;
}

export interface EventRecord {
  id: string;
  type: string;
  payload: WebhookPayloadData;
  status: EventStatus;
  attemptCount: number;
  maxAttempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttemptRecord {
  id: string;
  eventId: string;
  attemptNumber: number;
  workerId: string;
  startedAt: string;
  finishedAt: string | null;
  status: 'SUCCESS' | 'FAILED' | 'RETRYING' | string;
  error: string | null;
}

export interface EventDetail extends EventRecord {
  attempts: AttemptRecord[];
}

export interface IncomingWebhookInput {
  eventId: string;
  type: string;
  data: {
    orderId: string;
    customerId: string;
    simulate?: string;
  };
}
