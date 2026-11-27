import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getEventDetail,
  listEvents,
  retryEvent,
  sendWebhook,
} from './api/operations';
import type { EventDetail, EventRecord, EventStatus } from './types/webhook';
import './App.css';

type StatusFilter = 'ALL' | EventStatus;

const POLL_INTERVAL_MS = 2000;

function formatTimestamp(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString();
}

export function App() {
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [filter, setFilter] = useState<StatusFilter>('ALL');

  const [selectedEvent, setSelectedEvent] = useState<EventDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  // Quick webhook simulator form state
  const [simEventId, setSimEventId] = useState<string>(
    () => `evt_${Date.now()}`,
  );
  const [simOrderId, setSimOrderId] = useState<string>(
    () => `ORD-${Math.floor(1000 + Math.random() * 9000)}`,
  );
  const [simMode, setSimMode] = useState<string>('ok');
  const [sending, setSending] = useState<boolean>(false);

  const fetchEvents = useCallback(async () => {
    try {
      const data = await listEvents(100, 0);
      setEvents(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load events');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchEvents();
  }, [fetchEvents]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      void fetchEvents();
      if (selectedEvent) {
        void getEventDetail(selectedEvent.id)
          .then(setSelectedEvent)
          .catch(() => undefined);
      }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchEvents, selectedEvent]);

  const counts = useMemo(() => {
    const summary = {
      ALL: events.length,
      PENDING: 0,
      PROCESSING: 0,
      COMPLETED: 0,
      FAILED: 0,
    };
    for (const ev of events) {
      if (ev.status in summary) {
        summary[ev.status] += 1;
      }
    }
    return summary;
  }, [events]);

  const filteredEvents = useMemo(() => {
    if (filter === 'ALL') return events;
    return events.filter((ev) => ev.status === filter);
  }, [events, filter]);

  async function handleInspect(eventId: string) {
    setDetailLoading(true);
    try {
      const detail = await getEventDetail(eventId);
      setSelectedEvent(detail);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load event details',
      );
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleRetry(eventId: string) {
    setRetryingId(eventId);
    try {
      await retryEvent(eventId);
      await fetchEvents();
      if (selectedEvent?.id === eventId) {
        const updated = await getEventDetail(eventId);
        setSelectedEvent(updated);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Manual retry failed');
    } finally {
      setRetryingId(null);
    }
  }

  async function handleSendTest(e: React.FormEvent) {
    e.preventDefault();
    if (!simEventId.trim() || !simOrderId.trim()) return;
    setSending(true);
    try {
      await sendWebhook({
        eventId: simEventId.trim(),
        type: 'order.created',
        data: {
          orderId: simOrderId.trim(),
          customerId: 'CUS-UI',
          simulate: simMode,
        },
      });
      setSimEventId(`evt_${Date.now()}`);
      setSimOrderId(`ORD-${Math.floor(1000 + Math.random() * 9000)}`);
      await fetchEvents();
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send webhook');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1 className="title">Webhook Processor Operations</h1>
          <p className="subtitle">
            Monitor received events, worker processing attempts, errors, and
            manual retries.
          </p>
        </div>

        <div className="header-actions">
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            Auto-refresh (2s)
          </label>
          <button
            type="button"
            className="btn"
            onClick={() => void fetchEvents()}
          >
            Refresh
          </button>
        </div>
      </header>

      {error && <div className="error-banner">{error}</div>}

      <section className="stats-grid" aria-label="Event status summary">
        {(
          ['ALL', 'PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'] as const
        ).map((status) => (
          <button
            key={status}
            type="button"
            className={`stat-card ${filter === status ? 'active' : ''}`}
            onClick={() => setFilter(status)}
          >
            <div className="stat-label">{status}</div>
            <div className="stat-value">{counts[status]}</div>
          </button>
        ))}
      </section>

      <section className="card" aria-label="Send test webhook">
        <form className="simulator-form" onSubmit={handleSendTest}>
          <div className="field">
            <label htmlFor="sim-event-id">Event ID</label>
            <input
              id="sim-event-id"
              value={simEventId}
              onChange={(e) => setSimEventId(e.target.value)}
              placeholder="evt_123"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="sim-order-id">Order ID</label>
            <input
              id="sim-order-id"
              value={simOrderId}
              onChange={(e) => setSimOrderId(e.target.value)}
              placeholder="ORD-1001"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="sim-mode">Simulate</label>
            <select
              id="sim-mode"
              value={simMode}
              onChange={(e) => setSimMode(e.target.value)}
            >
              <option value="ok">ok</option>
              <option value="fail_then_succeed:2">fail_then_succeed:2</option>
              <option value="always_fail">always_fail</option>
              <option value="slow:10">slow:10</option>
            </select>
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={sending}
          >
            {sending ? 'Sending...' : 'Send Webhook'}
          </button>
        </form>
      </section>

      <section className="card" aria-label="Received events">
        <div className="table-wrap">
          {loading ? (
            <div className="empty-state">Loading events...</div>
          ) : filteredEvents.length === 0 ? (
            <div className="empty-state">
              No events found{filter !== 'ALL' ? ` with status ${filter}` : ''}.
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Event ID</th>
                  <th>Type</th>
                  <th>Order ID</th>
                  <th>Status</th>
                  <th>Attempts</th>
                  <th>Last Error</th>
                  <th>Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td>
                      <code>{ev.id}</code>
                    </td>
                    <td>{ev.type}</td>
                    <td>
                      <code>{ev.payload?.orderId ?? '—'}</code>
                    </td>
                    <td>
                      <span className={`badge badge-${ev.status}`}>
                        {ev.status}
                      </span>
                    </td>
                    <td>
                      {ev.attemptCount} / {ev.maxAttempts}
                    </td>
                    <td className="error-cell" title={ev.lastError ?? ''}>
                      {ev.lastError ?? '—'}
                    </td>
                    <td>{formatTimestamp(ev.updatedAt)}</td>
                    <td>
                      <div className="actions-cell">
                        <button
                          type="button"
                          className="btn"
                          onClick={() => void handleInspect(ev.id)}
                          disabled={detailLoading}
                        >
                          History
                        </button>
                        {ev.status === 'FAILED' && (
                          <button
                            type="button"
                            className="btn btn-retry"
                            onClick={() => void handleRetry(ev.id)}
                            disabled={retryingId === ev.id}
                          >
                            {retryingId === ev.id ? 'Retrying...' : 'Retry'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {selectedEvent && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedEvent(null)}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2 className="title" style={{ fontSize: '1.15rem' }}>
                  Event <code>{selectedEvent.id}</code>
                </h2>
                <p className="subtitle">
                  Status:{' '}
                  <span className={`badge badge-${selectedEvent.status}`}>
                    {selectedEvent.status}
                  </span>{' '}
                  · Attempts: {selectedEvent.attemptCount} /{' '}
                  {selectedEvent.maxAttempts}
                </p>
              </div>
              <div className="actions-cell">
                {selectedEvent.status === 'FAILED' && (
                  <button
                    type="button"
                    className="btn btn-retry"
                    onClick={() => void handleRetry(selectedEvent.id)}
                    disabled={retryingId === selectedEvent.id}
                  >
                    {retryingId === selectedEvent.id
                      ? 'Retrying...'
                      : 'Manual Retry'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => setSelectedEvent(null)}
                >
                  Close
                </button>
              </div>
            </div>

            {selectedEvent.lastError && (
              <div className="error-banner">
                <strong>Last Error:</strong> {selectedEvent.lastError}
              </div>
            )}

            <div>
              <strong>Payload</strong>
              <pre className="payload-pre">
                {JSON.stringify(selectedEvent.payload, null, 2)}
              </pre>
            </div>

            <div>
              <strong>Attempt History ({selectedEvent.attempts.length})</strong>
              {selectedEvent.attempts.length === 0 ? (
                <div className="empty-state">No processing attempts yet.</div>
              ) : (
                <div className="table-wrap" style={{ marginTop: 8 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Worker</th>
                        <th>Status</th>
                        <th>Started</th>
                        <th>Finished</th>
                        <th>Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedEvent.attempts.map((att) => (
                        <tr key={att.id}>
                          <td>{att.attemptNumber}</td>
                          <td>
                            <code>{att.workerId}</code>
                          </td>
                          <td>
                            <span className={`badge badge-${att.status}`}>
                              {att.status}
                            </span>
                          </td>
                          <td>{formatTimestamp(att.startedAt)}</td>
                          <td>{formatTimestamp(att.finishedAt)}</td>
                          <td className="error-cell" title={att.error ?? ''}>
                            {att.error ?? '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
