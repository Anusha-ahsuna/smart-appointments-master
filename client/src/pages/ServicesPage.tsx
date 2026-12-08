import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { Banner, Shell } from '../components/Shell';
import { formatMoney } from '../format';
import type { Role, Service } from '../types';

function bookPath(role: Role | undefined, serviceId: string): string {
  if (role === 'customer') return `/book/${serviceId}`;
  if (role === 'staff') return '/staff';
  if (role === 'admin') return '/admin';
  return '/login';
}

export function ServicesPage() {
  const { user } = useAuth();
  const [services, setServices] = useState<Service[]>([]);
  const [currency, setCurrency] = useState('USD');
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.services(), api.config()])
      .then(([page, config]) => {
        setServices(page.data);
        setCurrency(config.currency);
      })
      .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'Could not load services'));
  }, []);

  return (
    <Shell title="Book a time that stays yours" lede="Pick a service. The calendar will only offer a slot one person can hold.">
      {error ? <Banner tone="error">{error}</Banner> : null}
      <div className="grid">
        {services.map((service) => (
          <article className="card" key={service.id}>
            <p className="kicker">{service.durationMinutes} min</p>
            <h2>{service.name}</h2>
            <p>{service.description}</p>
            <div className="card-foot">
              <strong>{formatMoney(service.priceCents, currency)}</strong>
              <Link className="btn primary" to={bookPath(user?.role, service.id)} state={{ from: `/book/${service.id}` }}>
                Book
              </Link>
            </div>
          </article>
        ))}
      </div>
      {services.length === 0 && !error ? <p className="muted">No services are on the book yet.</p> : null}
    </Shell>
  );
}
