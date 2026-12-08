import { FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { Banner, Field, Shell } from '../components/Shell';
import type { Service, User } from '../types';

export function AdminPeople() {
  const [users, setUsers] = useState<User[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    role: 'staff',
    serviceId: '',
  });

  async function load(nextQuery = q, nextRole = role) {
    const params = new URLSearchParams({ limit: '20' });
    if (nextQuery.trim()) params.set('q', nextQuery.trim());
    if (nextRole) params.set('role', nextRole);
    const [people, catalog] = await Promise.all([api.users(params), api.adminServices()]);
    setUsers(people.data);
    setServices(catalog.services);
    setForm((current) => ({ ...current, serviceId: current.serviceId || catalog.services[0]?.id || '' }));
  }

  useEffect(() => {
    load().catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'Could not load people'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createUser({
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email,
        password: form.password,
        role: form.role,
        serviceIds: form.role === 'staff' && form.serviceId ? [form.serviceId] : undefined,
      });
      setMessage('Account created.');
      setForm((current) => ({ ...current, firstName: '', lastName: '', email: '', password: '' }));
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not create the account');
    }
  }

  async function toggleActive(user: User) {
    setError('');
    try {
      await api.updateUser(user.id, { isActive: user.isActive === false });
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not update that person');
    }
  }

  return (
    <Shell title="People" lede="Customers register themselves. Create staff here and assign a service they can be booked for.">
      {error ? <Banner tone="error">{error}</Banner> : null}
      {message ? <Banner tone="ok">{message}</Banner> : null}
      <form className="filters" onSubmit={(event) => { event.preventDefault(); void load().catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'Search failed')); }}>
        <Field label="Search">
          <input value={q} onChange={(event) => setQ(event.target.value)} />
        </Field>
        <Field label="Role">
          <select value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="">Any</option>
            <option value="customer">Customer</option>
            <option value="staff">Staff</option>
            <option value="admin">Admin</option>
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
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Access</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id}>
                <td>
                  {user.firstName} {user.lastName}
                </td>
                <td>{user.email}</td>
                <td>{user.role}</td>
                <td>
                  <button className="btn ghost small" type="button" onClick={() => void toggleActive(user)}>
                    {user.isActive === false ? 'Activate' : 'Deactivate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="stack card" onSubmit={onCreate}>
        <h2>New account</h2>
        <div className="split">
          <Field label="First name">
            <input value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} />
          </Field>
          <Field label="Last name">
            <input value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} />
          </Field>
        </div>
        <Field label="Email">
          <input value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
        </Field>
        <Field label="Temporary password">
          <input
            type="password"
            value={form.password}
            onChange={(event) => setForm({ ...form, password: event.target.value })}
          />
        </Field>
        <div className="split">
          <Field label="Role">
            <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
              <option value="staff">Staff</option>
              <option value="admin">Admin</option>
              <option value="customer">Customer</option>
            </select>
          </Field>
          {form.role === 'staff' ? (
            <Field label="Service">
              <select value={form.serviceId} onChange={(event) => setForm({ ...form, serviceId: event.target.value })}>
                {services.map((service) => (
                  <option key={service.id} value={service.id}>
                    {service.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
        </div>
        <button className="btn primary" type="submit">
          Create account
        </button>
      </form>
    </Shell>
  );
}
