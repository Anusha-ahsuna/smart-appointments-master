import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../auth';
import { statusLabel } from '../format';
import type { Role } from '../types';

const links: Record<Role | 'guest', { to: string; label: string; end?: boolean }[]> = {
  guest: [
    { to: '/login', label: 'Sign in' },
    { to: '/register', label: 'Create account' },
  ],
  customer: [
    { to: '/', label: 'Services', end: true },
    { to: '/appointments', label: 'My bookings' },
  ],
  staff: [
    { to: '/staff', label: 'Appointments', end: true },
    { to: '/staff/hours', label: 'Hours' },
  ],
  admin: [
    { to: '/admin', label: 'Overview', end: true },
    { to: '/admin/appointments', label: 'Appointments' },
    { to: '/admin/services', label: 'Services' },
    { to: '/admin/people', label: 'People' },
  ],
};

export function Shell({ title, lede, children }: { title: string; lede?: string; children: ReactNode }) {
  const { user, logout } = useAuth();
  const items = links[user?.role ?? 'guest'];
  const home = user?.role === 'admin' ? '/admin' : user?.role === 'staff' ? '/staff' : '/';

  return (
    <div className="shell">
      <aside className="rail">
        <NavLink className="brand" to={home}>
          Alder
          <small>Appointment studio</small>
        </NavLink>
        <nav className="rail-nav">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        {user ? (
          <div className="rail-user">
            <strong>
              {user.firstName} {user.lastName}
            </strong>
            <span>{user.role}</span>
            <button className="btn ghost small" type="button" onClick={() => void logout()}>
              Sign out
            </button>
          </div>
        ) : null}
      </aside>
      <main className="content">
        <header className="page-head">
          <p className="kicker">Alder</p>
          <h1>{title}</h1>
          {lede ? <p className="lede">{lede}</p> : null}
        </header>
        {children}
      </main>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Banner({ tone, children }: { tone: 'error' | 'ok'; children: ReactNode }) {
  return (
    <div className={`banner ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  return <span className={`pill ${status}`}>{statusLabel(status)}</span>;
}
