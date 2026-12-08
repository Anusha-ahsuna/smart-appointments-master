import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { Banner, Field, Shell, StatusPill } from '../components/Shell';
import { formatWhen, isoDateInZone } from '../format';
import type { Appointment, Slot } from '../types';

export function AppointmentsPage() {
  const [rows, setRows] = useState<Appointment[]>([]);
  const [timezone, setTimezone] = useState('UTC');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState<Slot[]>([]);
  const [startsAt, setStartsAt] = useState('');

  async function load() {
    const [page, config] = await Promise.all([api.myAppointments(), api.config()]);
    setRows(page.data);
    setTimezone(config.timezone);
    setDate(isoDateInZone(config.timezone, 1));
  }

  useEffect(() => {
    load().catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'Could not load bookings'));
  }, []);

  useEffect(() => {
    const current = rows.find((row) => row.id === editing);
    if (!current || !date) return;
    api
      .slots(current.staffId, current.serviceId, date)
      .then((result) => setSlots(result.slots))
      .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'Could not load times'));
  }, [editing, date, rows]);

  async function cancel(id: string) {
    setError('');
    try {
      await api.cancelMine(id, 'Cancelled by customer');
      setMessage('Booking cancelled. That time is free again.');
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not cancel');
    }
  }

  async function reschedule(id: string) {
    if (!startsAt) {
      setError('Choose a new time.');
      return;
    }
    setError('');
    try {
      await api.reschedule(id, startsAt);
      setMessage('Time updated. It is pending confirmation again.');
      setEditing(null);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not reschedule');
    }
  }

  return (
    <Shell title="My bookings" lede="Pending visits still need a staff member to accept them.">
      {error ? <Banner tone="error">{error}</Banner> : null}
      {message ? <Banner tone="ok">{message}</Banner> : null}
      <div className="stack">
        {rows.map((row) => {
          const open = row.status === 'pending' || row.status === 'confirmed';
          return (
            <article className="ticket" key={row.id}>
              <div>
                <p className="kicker">{row.serviceName}</p>
                <h2>{formatWhen(row.startsAt, timezone)}</h2>
                <p>With {row.staffName}</p>
                {row.statusReason ? <p className="muted">{row.statusReason}</p> : null}
              </div>
              <div className="row-actions">
                <StatusPill status={row.status} />
                {open ? (
                  <>
                    <button className="btn ghost small" type="button" onClick={() => setEditing(row.id)}>
                      Reschedule
                    </button>
                    <button className="btn danger small" type="button" onClick={() => void cancel(row.id)}>
                      Cancel
                    </button>
                  </>
                ) : null}
              </div>
              {editing === row.id ? (
                <div className="reschedule">
                  <Field label="New date">
                    <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                  </Field>
                  <div className="slots">
                    {slots.map((slot) => (
                      <button
                        key={slot.startsAt}
                        type="button"
                        className="slot"
                        aria-pressed={startsAt === slot.startsAt}
                        onClick={() => setStartsAt(slot.startsAt)}
                      >
                        {formatWhen(slot.startsAt, timezone)}
                      </button>
                    ))}
                  </div>
                  <button className="btn primary small" type="button" onClick={() => void reschedule(row.id)}>
                    Save new time
                  </button>
                </div>
              ) : null}
            </article>
          );
        })}
        {rows.length === 0 ? <p className="muted">You have no bookings yet.</p> : null}
      </div>
    </Shell>
  );
}
