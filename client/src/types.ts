export type Role = 'customer' | 'staff' | 'admin';

export type AppointmentStatus = 'pending' | 'confirmed' | 'rejected' | 'cancelled' | 'completed' | 'no_show';

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: Role;
  isActive: boolean;
  serviceIds?: string[];
}

export interface Service {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  priceCents: number;
  isActive: boolean;
}

export interface StaffMember {
  id: string;
  firstName: string;
  lastName: string;
  services?: { id: string; name: string }[];
}

export interface Slot {
  startsAt: string;
  endsAt: string;
}

export interface Appointment {
  id: string;
  customerId: string;
  staffId: string;
  serviceId: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  notes: string;
  statusReason: string;
  customerName: string;
  customerEmail: string;
  staffName: string;
  serviceName: string;
  durationMinutes: number;
  priceCents: number;
}

export interface AvailabilityWindow {
  weekday: number;
  startTime: string;
  endTime: string;
}

export interface Stats {
  today: number;
  pending: number;
  upcomingConfirmed: number;
  cancelledThisWeek: number;
  revenueCentsThisMonth: number;
  byStatus: { status: AppointmentStatus; count: number }[];
  timezone: string;
  currency: string;
}

export interface Page<T> {
  data: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AppConfig {
  timezone: string;
  currency: string;
}
