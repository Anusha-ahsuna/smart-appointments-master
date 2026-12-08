import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { Banner, Shell, StatusPill } from '../components/Shell';
import { formatWhen } from '../format';
import type { Appointment } from '../types';

export function StaffPage() {
  const [rows, setRows] = useState<Appointment[]>([]);
  const [timezone, setTimezone] = useState('UTC');
  const [error, setError] = useState('');

  async function load() {
    const [page, config] = await Promise.all([api.staffAppointments(), api.config()]);
    setRows(page.data);
    setTimezone(config.timezone);
  }

  useEffect(() => {
    load().catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'Could not load the day'));
  }, []);

  async function act(id: string, action: 'accept' | 'reject' | 'complete' | 'no-show' | 'cancel') {
    setError('');
    try {
      await api.staffAction(id, action, action === 'reject' ? 'Declined' : undefined);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not update the appointment');
    }
  }

  return (
    <Shell title="Your appointments" lede="Accept a request, or mark a visit once it has happened.">
      {error ? <Banner tone="error">{error}</Banner> : null}
      <div className="stack">
        {rows.map((row) => (
          <article className="ticket" key={row.id}>
            <div>
              <p className="kicker">{row.serviceName}</p>
              <h2>{formatWhen(row.startsAt, timezone)}</h2>
              <p>
                {row.customerName} · {row.customerEmail}
              </p>
              {row.notes ? <p className="muted">{row.notes}</p> : null}
            </div>
            <div className="row-actions">
              <StatusPill status={row.status} />
              {row.status === 'pending' ? (
                <>
                  <button className="btn primary small" type="button" onClick={() => void act(row.id, 'accept')}>
                    Accept
                  </button>
                  <button className="btn danger small" type="button" onClick={() => void act(row.id, 'reject')}>
                    Reject
                  </button>
                </>
              ) : null}
              {row.status === 'confirmed' ? (
                <>
                  <button className="btn primary small" type="button" onClick={() => void act(row.id, 'complete')}>
                    Complete
                  </button>
                  <button className="btn ghost small" type="button" onClick={() => void act(row.id, 'no-show')}>
                    No-show
                  </button>
                  <button className="btn danger small" type="button" onClick={() => void act(row.id, 'cancel')}>
                    Cancel
                  </button>
                </>
              ) : null}
            </div>
          </article>
        ))}
        {rows.length === 0 ? <p className="muted">Nothing is assigned to you yet.</p> : null}
      </div>
    </Shell>
  );
}
