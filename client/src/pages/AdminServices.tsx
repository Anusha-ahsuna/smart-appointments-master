import { FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { Banner, Field, Shell } from '../components/Shell';
import { formatMoney } from '../format';
import type { Service } from '../types';

const empty = { name: '', description: '', durationMinutes: '60', price: '120' };

export function AdminServices() {
  const [services, setServices] = useState<Service[]>([]);
  const [currency, setCurrency] = useState('USD');
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function load() {
    const [catalog, config] = await Promise.all([api.adminServices(), api.config()]);
    setServices(catalog.services);
    setCurrency(config.currency);
  }

  useEffect(() => {
    load().catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'Could not load services'));
  }, []);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createService({
        name: form.name,
        description: form.description,
        durationMinutes: Number(form.durationMinutes),
        priceCents: Math.round(Number(form.price) * 100),
      });
      setForm(empty);
      setMessage('Service added.');
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not save the service');
    }
  }

  async function toggle(service: Service) {
    setError('');
    try {
      await api.updateService(service.id, { isActive: !service.isActive });
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not update the service');
    }
  }

  return (
    <Shell title="Services" lede="Deactivated services stay on old bookings and disappear from the public book.">
      {error ? <Banner tone="error">{error}</Banner> : null}
      {message ? <Banner tone="ok">{message}</Banner> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Length</th>
              <th>Price</th>
              <th>Bookable</th>
            </tr>
          </thead>
          <tbody>
            {services.map((service) => (
              <tr key={service.id}>
                <td>
                  <strong>{service.name}</strong>
                  <div className="muted">{service.description}</div>
                </td>
                <td>{service.durationMinutes} min</td>
                <td>{formatMoney(service.priceCents, currency)}</td>
                <td>
                  <button className="btn ghost small" type="button" onClick={() => void toggle(service)}>
                    {service.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="stack card" onSubmit={onCreate}>
        <h2>New service</h2>
        <Field label="Name">
          <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        </Field>
        <Field label="Description">
          <textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
        </Field>
        <div className="split">
          <Field label="Minutes">
            <input
              type="number"
              min={5}
              value={form.durationMinutes}
              onChange={(event) => setForm({ ...form, durationMinutes: event.target.value })}
            />
          </Field>
          <Field label="Price">
            <input value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} />
          </Field>
        </div>
        <button className="btn primary" type="submit">
          Add service
        </button>
      </form>
    </Shell>
  );
}
