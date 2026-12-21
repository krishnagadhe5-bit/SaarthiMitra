import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { ToastProvider } from './components/ui/Toast';
import { AppLayout, RequirePermission } from './components/layout/AppLayout';
import { PageLoading, EmptyState } from './components/ui/States';
import { Card } from './components/ui/primitives';
import LoginPage from './pages/auth/LoginPage';

const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const UsersListPage = lazy(() => import('./pages/users/UsersListPage'));
const UserDetailPage = lazy(() => import('./pages/users/UserDetailPage'));
const DriverVerificationPage = lazy(() => import('./pages/drivers/DriverVerificationPage'));
const DriverVerificationDetailPage = lazy(() => import('./pages/drivers/DriverVerificationDetailPage'));
const MechanicsListPage = lazy(() => import('./pages/mechanics/MechanicsListPage'));
const MechanicDetailPage = lazy(() => import('./pages/mechanics/MechanicDetailPage'));
const VerificationPage = lazy(() => import('./pages/mechanics/VerificationPage'));
const ServiceCategoriesPage = lazy(() => import('./pages/mechanics/ServiceCategoriesPage'));
const GaragesPage = lazy(() => import('./pages/garages/GaragesPage'));
const RequestsListPage = lazy(() => import('./pages/requests/RequestsListPage'));
const RequestDetailPage = lazy(() => import('./pages/requests/RequestDetailPage'));
import ChangePasswordPage from './pages/auth/ChangePasswordPage';
const TrackingPage = lazy(() => import('./pages/tracking/TrackingPage'));
const TicketsListPage = lazy(() => import('./pages/support/TicketsListPage'));
const TicketDetailPage = lazy(() => import('./pages/support/TicketDetailPage'));
const RatingsPage = lazy(() => import('./pages/reviews/RatingsPage'));
const FeedbackPage = lazy(() => import('./pages/reviews/FeedbackPage'));
const ComposePage = lazy(() => import('./pages/notifications/ComposePage'));
const HistoryPage = lazy(() => import('./pages/notifications/HistoryPage'));
const NotificationDetailPage = lazy(() => import('./pages/notifications/NotificationDetailPage'));
const StaffListPage = lazy(() => import('./pages/team/StaffListPage'));
const StaffDetailPage = lazy(() => import('./pages/team/StaffDetailPage'));
const RolesPage = lazy(() => import('./pages/team/RolesPage'));
const AIAnalyticsPage = lazy(() => import('./pages/ai/AIAnalyticsPage'));
const KnowledgeBasePage = lazy(() => import('./pages/kb/KnowledgeBasePage'));
const ArticlePage = lazy(() => import('./pages/kb/ArticlePage'));
const NewArticlePage = lazy(() => import('./pages/kb/ArticlePage').then((m) => ({ default: m.NewArticlePage })));
const TransactionsPage = lazy(() => import('./pages/finance/TransactionsPage'));
const RevenuePage = lazy(() => import('./pages/finance/RevenuePage'));
const PayoutsPage = lazy(() => import('./pages/finance/PayoutsPage'));
const MechanicSettlementPage = lazy(() => import('./pages/finance/MechanicSettlementPage'));
const ReportsPage = lazy(() => import('./pages/analytics/ReportsPage'));
const PerformancePage = lazy(() => import('./pages/analytics/PerformancePage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const SecurityPage = lazy(() => import('./pages/SecurityPage'));
const AuditLogsPage = lazy(() => import('./pages/AuditLogsPage'));
const DataPage = lazy(() => import('./pages/DataPage'));

function NotFound() {
  return (
    <Card><EmptyState title="Page not found" description="The page you're looking for doesn't exist or has moved."
      action={<Link to="/" className="text-sm font-medium text-accent-600">Back to dashboard</Link>} /></Card>
  );
}

const guard = (perms: Parameters<typeof RequirePermission>[0]['anyOf'], el: React.ReactNode) =>
  <RequirePermission anyOf={perms}>{el}</RequirePermission>;

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Suspense fallback={<div className="p-8"><PageLoading /></div>}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route element={<AppLayout />}>
                <Route index element={guard(['dashboard.view'], <DashboardPage />)} />
                <Route path="users" element={guard(['users.view'], <UsersListPage />)} />
                <Route path="users/:id" element={guard(['users.view'], <UserDetailPage />)} />
                <Route path="drivers/verification" element={guard(['users.view'], <DriverVerificationPage />)} />
                <Route path="drivers/verification/:id" element={guard(['users.view'], <DriverVerificationDetailPage />)} />
                <Route path="mechanics" element={guard(['mechanics.view'], <MechanicsListPage />)} />
                <Route path="mechanics/verification" element={guard(['mechanics.view'], <VerificationPage />)} />
                <Route path="mechanics/:id" element={guard(['mechanics.view'], <MechanicDetailPage />)} />
                <Route path="service-categories" element={guard(['categories.view'], <ServiceCategoriesPage />)} />
                <Route path="garages" element={guard(['mechanics.view'], <GaragesPage />)} />
                <Route path="requests" element={guard(['requests.view'], <RequestsListPage group="all" />)} />
                <Route path="requests/active" element={guard(['requests.view'], <RequestsListPage group="active" />)} />
                <Route path="requests/completed" element={guard(['requests.view'], <RequestsListPage group="completed" />)} />
                <Route path="requests/cancelled" element={guard(['requests.view'], <RequestsListPage group="cancelled" />)} />
                <Route path="requests/:id" element={guard(['requests.view'], <RequestDetailPage />)} />
                <Route path="account/password" element={<ChangePasswordPage />} />
                <Route path="tracking" element={guard(['tracking.view'], <TrackingPage />)} />
                <Route path="support/complaints" element={guard(['support.view'], <TicketsListPage key="complaint" type="complaint" />)} />
                <Route path="support/complaints/:id" element={guard(['support.view'], <TicketDetailPage />)} />
                <Route path="support/tickets" element={guard(['support.view'], <TicketsListPage key="support" type="support" />)} />
                <Route path="support/tickets/:id" element={guard(['support.view'], <TicketDetailPage />)} />
                <Route path="reviews/ratings" element={guard(['reviews.view'], <RatingsPage />)} />
                <Route path="reviews/feedback" element={guard(['reviews.view'], <FeedbackPage />)} />
                <Route path="notifications" element={guard(['notifications.send'], <ComposePage />)} />
                <Route path="notifications/history" element={guard(['notifications.send'], <HistoryPage />)} />
                <Route path="notifications/history/:id" element={guard(['notifications.send'], <NotificationDetailPage />)} />
                <Route path="team/staff" element={guard(['staff.manage'], <StaffListPage />)} />
                <Route path="team/staff/:id" element={guard(['staff.manage'], <StaffDetailPage />)} />
                <Route path="team/roles" element={guard(['staff.manage'], <RolesPage />)} />
                <Route path="ai/analytics" element={guard(['analytics.view'], <AIAnalyticsPage />)} />
                <Route path="ai/knowledge-base" element={guard(['kb.view'], <KnowledgeBasePage />)} />
                <Route path="ai/knowledge-base/new" element={guard(['kb.edit'], <NewArticlePage />)} />
                <Route path="ai/knowledge-base/:id" element={guard(['kb.view'], <ArticlePage />)} />
                <Route path="finance/transactions" element={guard(['finance.view'], <TransactionsPage />)} />
                <Route path="finance/revenue" element={guard(['finance.view'], <RevenuePage />)} />
                <Route path="finance/payouts" element={guard(['finance.view'], <PayoutsPage />)} />
                <Route path="finance/payouts/:mechanicId" element={guard(['finance.view'], <MechanicSettlementPage />)} />
                <Route path="analytics/reports" element={guard(['analytics.view'], <ReportsPage />)} />
                <Route path="analytics/performance" element={guard(['analytics.view'], <PerformancePage />)} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="security" element={<SecurityPage />} />
                <Route path="audit-logs" element={guard(['audit.view'], <AuditLogsPage />)} />
                <Route path="data" element={guard(['data.manage'], <DataPage />)} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </Suspense>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

