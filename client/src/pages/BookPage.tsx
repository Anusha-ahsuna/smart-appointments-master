import { FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Banner, Field, Shell } from '../components/Shell';
import { formatMoney, formatTime, isoDateInZone } from '../format';
import type { Service, Slot, StaffMember } from '../types';

export function BookPage() {
  const { serviceId = '' } = useParams();
  const [service, setService] = useState<Service | null>(null);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [staffId, setStaffId] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [currency, setCurrency] = useState('USD');
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState<Slot[]>([]);
  const [startsAt, setStartsAt] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.service(serviceId), api.staff(serviceId), api.config()])
      .then(([serviceResult, staffResult, config]) => {
        if (cancelled) return;
        setService(serviceResult.service);
        setStaff(staffResult.staff);
        setTimezone(config.timezone);
        setCurrency(config.currency);
        setDate(isoDateInZone(config.timezone, 1));
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof ApiError ? caught.message : 'Could not start this booking');
      });
    return () => {
      cancelled = true;
    };
  }, [serviceId]);

  useEffect(() => {
    if (!staffId || !date) return;
    let cancelled = false;
    setStartsAt('');
    api
      .slots(staffId, serviceId, date)
      .then((result) => {
        if (!cancelled) setSlots(result.slots);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof ApiError ? caught.message : 'Could not load times');
      });
    return () => {
      cancelled = true;
    };
  }, [staffId, date, serviceId]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!startsAt) {
      setError('Choose an open time.');
      return;
    }
    setError('');
    try {
      const result = await api.book({ staffId, serviceId, startsAt, notes });
      setDone(result.appointment.startsAt);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not book that time');
    }
  }

  if (done) {
    return (
      <Shell title="You're on the book" lede="The visit is pending until the staff member accepts it.">
        <Banner tone="ok">Held for {formatTime(done, timezone)}.</Banner>
        <Link className="btn primary" to="/appointments">
          View my bookings
        </Link>
      </Shell>
    );
  }

  return (
    <Shell title={service ? service.name : 'Book'} lede={service ? `${service.durationMinutes} minutes · ${formatMoney(service.priceCents, currency)}` : 'Loading the service…'}>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <form className="stack" onSubmit={onSubmit}>
        <fieldset>
          <legend>Who would you like to see?</legend>
          <div className="choice-row">
            {staff.map((person) => (
              <button
                key={person.id}
                type="button"
                className={person.id === staffId ? 'choice selected' : 'choice'}
                onClick={() => setStaffId(person.id)}
              >
                {person.firstName} {person.lastName}
              </button>
            ))}
          </div>
          {staff.length === 0 ? <p className="muted">Nobody is assigned to this service yet.</p> : null}
        </fieldset>
        <Field label={`Date (${timezone})`}>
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
              {formatTime(slot.startsAt, timezone)}
            </button>
          ))}
        </div>
        {staffId && date && slots.length === 0 ? <p className="muted">No open times this day.</p> : null}
        <Field label="Note for the studio (optional)">
          <textarea value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} />
        </Field>
        <button className="btn primary" type="submit">
          Request this time
        </button>
      </form>
    </Shell>
  );
}
