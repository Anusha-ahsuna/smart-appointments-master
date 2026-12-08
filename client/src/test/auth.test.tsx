import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('auth screens', () => {
  beforeEach(() => {
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/auth/refresh')) return jsonResponse({ error: { message: 'Sign in required' } }, 401);
      if (url.includes('/api/config')) return jsonResponse({ timezone: 'UTC', currency: 'USD' });
      if (url.includes('/api/services')) return jsonResponse({ data: [], page: 1, limit: 50, total: 0, totalPages: 1 });
      return jsonResponse({});
    }) as typeof fetch;
  });

  it('asks for an email before calling the API', async () => {
    const user = userEvent.setup();
    renderAt('/login');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter your email address.');
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/auth/login'), expect.anything());
  });

  it('sends a signed-out visitor from a protected page to sign in', async () => {
    renderAt('/appointments');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('shows an empty booking history', async () => {
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/auth/refresh')) {
        return jsonResponse({ accessToken: 'token', user: { id: '1', role: 'customer' } });
      }
      if (url.includes('/api/auth/me')) {
        return jsonResponse({
          user: { id: '1', email: 'quinn@alder.test', firstName: 'Quinn', lastName: 'Adler', phone: null, role: 'customer' },
        });
      }
      if (url.includes('/api/config')) return jsonResponse({ timezone: 'UTC', currency: 'USD' });
      if (url.includes('/api/appointments/me')) {
        return jsonResponse({ data: [], page: 1, limit: 20, total: 0, totalPages: 1 });
      }
      return jsonResponse({});
    }) as typeof fetch;

    renderAt('/appointments');
    expect(await screen.findByText('You have no bookings yet.')).toBeInTheDocument();
  });
});
