import { FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { Banner, Field, Shell, StatusPill } from '../components/Shell';
import { formatWhen } from '../format';
import type { Appointment, AppointmentStatus } from '../types';

const STATUSES: AppointmentStatus[] = ['pending', 'confirmed', 'rejected', 'cancelled', 'completed', 'no_show'];

export function AdminAppointments() {
  const [rows, setRows] = useState<Appointment[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [timezone, setTimezone] = useState('UTC');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState<Record<string, AppointmentStatus>>({});

  async function load(nextPage = page, nextQuery = q, nextStatus = status) {
    const params = new URLSearchParams({ page: String(nextPage), limit: '10' });
    if (nextQuery.trim()) params.set('q', nextQuery.trim());
    if (nextStatus) params.set('status', nextStatus);
    const [result, config] = await Promise.all([api.adminAppointments(params), api.config()]);
    setRows(result.data);
    setPage(result.page);
    setTotalPages(result.totalPages);
    setTimezone(config.timezone);
  }

  useEffect(() => {
    load(1).catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'Could not load appointments'));
    // The first view is unfiltered. Search submits explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSearch(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      await load(1);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not search');
    }
  }

  async function save(id: string) {
    const next = drafts[id];
    if (!next) return;
    setError('');
    try {
      await api.updateStatus(id, next);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not update status');
    }
  }

  return (
    <Shell title="All appointments" lede="Search by person or service. Status changes are checked against the same overlap rule as new bookings.">
      {error ? <Banner tone="error">{error}</Banner> : null}
      <form className="filters" onSubmit={onSearch}>
        <Field label="Search">
          <input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Name or service" />
        </Field>
        <Field label="Status">
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">Any</option>
            {STATUSES.map((item) => (
              <option key={item} value={item}>
                {item.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
        </Field>
        <button className="btn primary" type="submit">
          Apply
        </button>
      </form>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Customer</th>
              <th>Staff</th>
              <th>Service</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{formatWhen(row.startsAt, timezone)}</td>
                <td>{row.customerName}</td>
                <td>{row.staffName}</td>
                <td>{row.serviceName}</td>
                <td>
                  <div className="row-actions">
                    <StatusPill status={row.status} />
                    <select
                      aria-label={`Status for ${row.customerName}`}
                      value={drafts[row.id] ?? row.status}
                      onChange={(event) =>
                        setDrafts((current) => ({ ...current, [row.id]: event.target.value as AppointmentStatus }))
                      }
                    >
                      {STATUSES.map((item) => (
                        <option key={item} value={item}>
                          {item.replaceAll('_', ' ')}
                        </option>
                      ))}
                    </select>
                    <button className="btn ghost small" type="button" onClick={() => void save(row.id)}>
                      Update
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? <p className="muted">No appointments match.</p> : null}
      <div className="pager">
        <button className="btn ghost small" type="button" disabled={page <= 1} onClick={() => void load(page - 1)}>
          Previous
        </button>
        <span>
          Page {page} of {totalPages}
        </span>
        <button
          className="btn ghost small"
          type="button"
          disabled={page >= totalPages}
          onClick={() => void load(page + 1)}
        >
          Next
        </button>
      </div>
    </Shell>
  );
}
