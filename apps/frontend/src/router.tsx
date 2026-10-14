import { createBrowserRouter, createMemoryRouter, Navigate, type RouteObject } from 'react-router';
import { AuthGate, GuestOnly, RequireRole } from './auth/guards';
import { STAFF_ROLES } from './auth/types';
import { AppLayout } from './components/AppLayout';
import { BoardPage } from './pages/BoardPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { CustomerAreaPage } from './pages/CustomerAreaPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { StaffHomePage } from './pages/StaffHomePage';

export const routes: RouteObject[] = [
  {
    element: <AuthGate />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <BoardPage /> },
          {
            element: <GuestOnly />,
            children: [
              { path: 'accedi', element: <LoginPage /> },
              { path: 'registrati', element: <RegisterPage /> },
            ],
          },
          {
            element: <RequireRole roles={['customer', ...STAFF_ROLES]} />,
            children: [{ path: 'cambia-password', element: <ChangePasswordPage /> }],
          },
          {
            element: <RequireRole roles={['customer']} />,
            children: [{ path: 'area', element: <CustomerAreaPage /> }],
          },
          {
            element: <RequireRole roles={STAFF_ROLES} />,
            children: [{ path: 'gestionale', element: <StaffHomePage /> }],
          },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
export const createTestRouter = (initialEntries: string[]) => createMemoryRouter(routes, { initialEntries });
