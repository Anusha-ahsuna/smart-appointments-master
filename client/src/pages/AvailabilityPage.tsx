import { FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { Banner, Shell } from '../components/Shell';
import { WEEKDAYS } from '../format';
import type { AvailabilityWindow } from '../types';

export function AvailabilityPage() {
  const [windows, setWindows] = useState<AvailabilityWindow[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    api
      .myAvailability()
      .then((result) => setWindows(result.windows))
      .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'Could not load hours'));
  }, []);

  function update(index: number, patch: Partial<AvailabilityWindow>) {
    setWindows((current) => current.map((window, item) => (item === index ? { ...window, ...patch } : window)));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const saved = await api.saveAvailability(windows);
      setWindows(saved.windows);
      setMessage('Hours saved. New bookings will use these windows.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not save hours');
    }
  }

  return (
    <Shell title="Your hours" lede="Monday is 1. Windows on the same day must not overlap. Saving replaces the whole week.">
      {error ? <Banner tone="error">{error}</Banner> : null}
      {message ? <Banner tone="ok">{message}</Banner> : null}
      <form className="stack" onSubmit={onSubmit}>
        {windows.map((window, index) => (
          <div className="window-row" key={`${window.weekday}-${index}`}>
            <select
              aria-label="Weekday"
              value={window.weekday}
              onChange={(event) => update(index, { weekday: Number(event.target.value) })}
            >
              {WEEKDAYS.map((name, day) => (
                <option key={name} value={day + 1}>
                  {name}
                </option>
              ))}
            </select>
            <input
              aria-label="Start"
              type="time"
              value={window.startTime}
              onChange={(event) => update(index, { startTime: event.target.value })}
            />
            <span>to</span>
            <input
              aria-label="End"
              type="time"
              value={window.endTime}
              onChange={(event) => update(index, { endTime: event.target.value })}
            />
            <button
              className="btn ghost small"
              type="button"
              onClick={() => setWindows((current) => current.filter((_, item) => item !== index))}
            >
              Remove
            </button>
          </div>
        ))}
        <div className="row-actions">
          <button
            className="btn ghost"
            type="button"
            onClick={() => setWindows((current) => [...current, { weekday: 1, startTime: '09:00', endTime: '17:00' }])}
          >
            Add window
          </button>
          <button className="btn primary" type="submit">
            Save hours
          </button>
        </div>
      </form>
    </Shell>
  );
}
