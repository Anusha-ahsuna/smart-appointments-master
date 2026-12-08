import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { Banner, Shell } from '../components/Shell';
import { formatMoney, statusLabel } from '../format';
import type { Stats } from '../types';

export function AdminHome() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .stats()
      .then(setStats)
      .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'Could not load stats'));
  }, []);

  return (
    <Shell title="Studio overview" lede={stats ? `Times are kept in ${stats.timezone}.` : 'Loading the book.'}>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {stats ? (
        <>
          <section className="stats">
            <article className="stat">
              <span>Today</span>
              <strong>{stats.today}</strong>
            </article>
            <article className="stat">
              <span>Pending</span>
              <strong>{stats.pending}</strong>
            </article>
            <article className="stat">
              <span>Upcoming confirmed</span>
              <strong>{stats.upcomingConfirmed}</strong>
            </article>
            <article className="stat">
              <span>Cancelled this week</span>
              <strong>{stats.cancelledThisWeek}</strong>
            </article>
            <article className="stat">
              <span>Completed this month</span>
              <strong>{formatMoney(stats.revenueCentsThisMonth, stats.currency)}</strong>
            </article>
          </section>
          <ul className="status-list">
            {stats.byStatus.map((item) => (
              <li key={item.status}>
                <span>{statusLabel(item.status)}</span>
                <strong>{item.count}</strong>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Shell>
  );
}
