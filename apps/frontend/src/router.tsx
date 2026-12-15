import { createBrowserRouter, createMemoryRouter, Navigate, type RouteObject } from 'react-router';
import { PrivacyGate } from './auth/PrivacyGate';
import { AuthGate, GuestOnly, RequireRole } from './auth/guards';
import { STAFF_ROLES } from './auth/types';
import { RequireFeature } from './features/FeaturesContext';
import { AppLayout } from './components/AppLayout';
import { BoardPage } from './pages/BoardPage';
import { BookPage } from './pages/BookPage';
import { ProfilePage } from './pages/ProfilePage';
import { TodayPage } from './pages/staff/TodayPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { CustomerAreaPage } from './pages/CustomerAreaPage';
import { LoginPage } from './pages/LoginPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { RegisterPage } from './pages/RegisterPage';
import { SupportPage } from './pages/SupportPage';
import { AccountsPage } from './pages/staff/admin/AccountsPage';
import { HoursPage } from './pages/staff/admin/HoursPage';
import { PricesPage } from './pages/staff/admin/PricesPage';
import { AgendaPage } from './pages/staff/AgendaPage';
import { CardPrintPage } from './pages/staff/CardPrintPage';
import { ClosurePage } from './pages/staff/ClosurePage';
import { CustomerPage } from './pages/staff/CustomerPage';
import { DisputesPage } from './pages/staff/DisputesPage';
import { NewCustomerPage } from './pages/staff/NewCustomerPage';
import { RefundsPage } from './pages/staff/RefundsPage';
import { SearchPage } from './pages/staff/SearchPage';
import { SpecialEventPage } from './pages/staff/SpecialEventPage';
import { StaffLayout } from './pages/staff/StaffLayout';
import { UnpaidPage } from './pages/staff/UnpaidPage';

export const routes: RouteObject[] = [
  {
    element: <AuthGate />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <BoardPage /> },
          { path: 'privacy', element: <PrivacyPage /> },
          {
            element: <GuestOnly />,
            children: [
              { path: 'accedi', element: <LoginPage /> },
              {
                element: <RequireFeature name="registration" />,
                children: [{ path: 'registrati', element: <RegisterPage /> }],
              },
            ],
          },
          {
            element: <RequireRole roles={['customer', ...STAFF_ROLES]} />,
            children: [{ path: 'cambia-password', element: <ChangePasswordPage /> }],
          },
          {
            element: <RequireRole roles={['customer']} />,
            children: [
              {
                element: <PrivacyGate />,
                children: [
                  { path: 'area', element: <CustomerAreaPage /> },
                  { path: 'prenota', element: <BookPage /> },
                  { path: 'profilo', element: <ProfilePage /> },
                  {
                    element: <RequireFeature name="disputes" />,
                    children: [{ path: 'area/assistenza', element: <SupportPage /> }],
                  },
                ],
              },
            ],
          },
          {
            element: <RequireRole roles={STAFF_ROLES} />,
            children: [
              {
                path: 'gestionale',
                element: <StaffLayout />,
                children: [
                  { index: true, element: <TodayPage /> },
                  { path: 'tabellone', element: <AgendaPage /> },
                  { path: 'cerca', element: <SearchPage /> },
                  { path: 'clienti/:id', element: <CustomerPage /> },
                  { path: 'nuovo-cliente', element: <NewCustomerPage /> },
                  { path: 'tessera/:customerId', element: <CardPrintPage /> },
                  { path: 'evento-speciale', element: <SpecialEventPage /> },
                  {
                    element: <RequireFeature name="closures" />,
                    children: [{ path: 'chiudi-campo', element: <ClosurePage /> }],
                  },
                  { path: 'non-pagate', element: <UnpaidPage /> },
                  { path: 'rimborsi', element: <RefundsPage /> },
                  {
                    element: <RequireFeature name="disputes" />,
                    children: [{ path: 'richieste', element: <DisputesPage /> }],
                  },
                  {
                    element: <RequireRole roles={['admin']} />,
                    children: [
                      {
                        element: <RequireFeature name="price_hours" />,
                        children: [
                          { path: 'prezzi', element: <PricesPage /> },
                          { path: 'orari', element: <HoursPage /> },
                        ],
                      },
                      {
                        element: <RequireFeature name="reception" />,
                        children: [{ path: 'account', element: <AccountsPage /> }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
export const createTestRouter = (initialEntries: string[]) => createMemoryRouter(routes, { initialEntries });
