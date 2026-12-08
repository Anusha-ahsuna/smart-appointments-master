import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { AdminAppointments } from './pages/AdminAppointments';
import { AdminHome } from './pages/AdminHome';
import { AdminPeople } from './pages/AdminPeople';
import { AdminServices } from './pages/AdminServices';
import { AppointmentsPage } from './pages/AppointmentsPage';
import { AvailabilityPage } from './pages/AvailabilityPage';
import { BookPage } from './pages/BookPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ServicesPage } from './pages/ServicesPage';
import { StaffPage } from './pages/StaffPage';
import type { Role } from './types';

function RequireAuth({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <p className="loading">Checking your session…</p>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!roles.includes(user.role)) {
    return (
      <main className="content">
        <h1>That page is reserved</h1>
        <p>Your role is {user.role}.</p>
      </main>
    );
  }
  return children;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<ServicesPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route
        path="/book/:serviceId"
        element={
          <RequireAuth roles={['customer']}>
            <BookPage />
          </RequireAuth>
        }
      />
      <Route
        path="/appointments"
        element={
          <RequireAuth roles={['customer']}>
            <AppointmentsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/staff"
        element={
          <RequireAuth roles={['staff']}>
            <StaffPage />
          </RequireAuth>
        }
      />
      <Route
        path="/staff/hours"
        element={
          <RequireAuth roles={['staff']}>
            <AvailabilityPage />
          </RequireAuth>
        }
      />
      <Route
        path="/admin"
        element={
          <RequireAuth roles={['admin']}>
            <AdminHome />
          </RequireAuth>
        }
      />
      <Route
        path="/admin/appointments"
        element={
          <RequireAuth roles={['admin']}>
            <AdminAppointments />
          </RequireAuth>
        }
      />
      <Route
        path="/admin/services"
        element={
          <RequireAuth roles={['admin']}>
            <AdminServices />
          </RequireAuth>
        }
      />
      <Route
        path="/admin/people"
        element={
          <RequireAuth roles={['admin']}>
            <AdminPeople />
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
