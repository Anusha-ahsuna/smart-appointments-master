import { API_BASE } from './baseUrl';
import type {
  AppConfig,
  Appointment,
  AvailabilityWindow,
  Page,
  Service,
  Slot,
  StaffMember,
  Stats,
  User,
} from './types';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

interface ErrorBody {
  error?: { code?: string; message?: string };
}

async function request<T>(path: string, options: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && retry && !path.startsWith('/api/auth/')) {
    const refreshed = await fetch(`${API_BASE}/api/auth/refresh`, { method: 'POST', credentials: 'include' });
    if (refreshed.ok) {
      const next = (await refreshed.json()) as { accessToken: string };
      accessToken = next.accessToken;
      return request<T>(path, options, false);
    }
    accessToken = null;
  }

  if (response.status === 204) return undefined as T;

  const body = (await response.json()) as T & ErrorBody;
  if (!response.ok) {
    throw new ApiError(response.status, body.error?.code ?? 'REQUEST_FAILED', body.error?.message ?? 'Request failed');
  }
  return body;
}

export interface SessionResult {
  accessToken: string;
  user: User;
}

export const api = {
  config: () => request<AppConfig>('/api/config'),
  services: () => request<Page<Service>>('/api/services?limit=50'),
  service: (id: string) => request<{ service: Service }>(`/api/services/${id}`),
  staff: (serviceId: string) => request<{ staff: StaffMember[] }>(`/api/staff?serviceId=${serviceId}`),
  slots: (staffId: string, serviceId: string, date: string) =>
    request<{ slots: Slot[] }>(`/api/staff/${staffId}/slots?serviceId=${serviceId}&date=${date}`),
  book: (input: { staffId: string; serviceId: string; startsAt: string; notes: string }) =>
    request<{ appointment: Appointment }>('/api/appointments', {
      method: 'POST',
      body: JSON.stringify({
        staffId: input.staffId,
        serviceId: input.serviceId,
        startsAt: input.startsAt,
        ...(input.notes.trim() ? { notes: input.notes.trim() } : {}),
      }),
    }),
  myAppointments: () => request<Page<Appointment>>('/api/appointments/me?limit=20'),
  cancelMine: (id: string, reason: string) =>
    request<{ appointment: Appointment }>(`/api/appointments/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  reschedule: (id: string, startsAt: string) =>
    request<{ appointment: Appointment }>(`/api/appointments/${id}/reschedule`, {
      method: 'POST',
      body: JSON.stringify({ startsAt }),
    }),
  staffAppointments: () => request<Page<Appointment>>('/api/staff/me/appointments?limit=50'),
  staffAction: (id: string, action: 'accept' | 'reject' | 'complete' | 'no-show' | 'cancel', reason?: string) =>
    request<{ appointment: Appointment }>(`/api/staff/appointments/${id}/${action}`, {
      method: 'POST',
      body: JSON.stringify(reason ? { reason } : {}),
    }),
  myAvailability: () => request<{ windows: AvailabilityWindow[] }>('/api/staff/me/availability'),
  saveAvailability: (windows: AvailabilityWindow[]) =>
    request<{ windows: AvailabilityWindow[] }>('/api/staff/me/availability', {
      method: 'PUT',
      body: JSON.stringify({
        windows: windows.map((window) => ({
          weekday: window.weekday,
          startTime: window.startTime.slice(0, 5),
          endTime: window.endTime.slice(0, 5),
        })),
      }),
    }),
  stats: () => request<Stats>('/api/admin/stats'),
  adminAppointments: (params: URLSearchParams) => request<Page<Appointment>>(`/api/admin/appointments?${params}`),
  updateStatus: (id: string, status: string) =>
    request<{ appointment: Appointment }>(`/api/admin/appointments/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  users: (params: URLSearchParams) => request<Page<User>>(`/api/admin/users?${params}`),
  createUser: (input: {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    role: string;
    serviceIds?: string[];
  }) =>
    request<{ user: User }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateUser: (id: string, patch: { isActive: boolean }) =>
    request<{ user: User }>(`/api/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  adminServices: () => request<{ services: Service[] }>('/api/admin/services'),
  createService: (input: { name: string; description: string; durationMinutes: number; priceCents: number }) =>
    request<{ service: Service }>('/api/services', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateService: (id: string, patch: { isActive: boolean }) =>
    request<{ service: Service }>(`/api/services/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  login: (email: string, password: string) =>
    request<SessionResult>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }, false),
  register: (input: { email: string; password: string; firstName: string; lastName: string }) =>
    request<SessionResult>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    }, false),
  refresh: () => request<SessionResult>('/api/auth/refresh', { method: 'POST' }, false),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }, false),
};
