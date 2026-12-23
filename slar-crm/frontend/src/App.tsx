import { Suspense, lazy, useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { ConfigProvider, theme, Form, Input, Button, Alert, Spin } from 'antd';
import { ArrowRight, Sun } from 'lucide-react';
import { DashboardLayout } from './layouts/DashboardLayout';
import { PageHeaderProvider } from './components/ui/PageHeaderContext';
import { useAuthStore } from './store/authStore';
import { useThemeStore } from './store/themeStore';
import { useSocketNotifications } from './hooks/useSocketNotifications';
import { api } from './lib/api';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { DealerProvider } from './context/DealerContext';
import DealerLayout from './layouts/DealerLayout';
import SalespersonLayout from './pages/salesperson/SalespersonLayout';
import { errorText } from './lib/documents';

const NotificationsPage = lazy(() => import('./pages/notifications/NotificationsPage'));
const Marketing = lazy(() => import('./marketing/Marketing'));
const Unsubscribe = lazy(() => import('./marketing/Unsubscribe'));
const SocialCallback = lazy(() => import('./marketing/SocialCallback'));
const DealerDashboard = lazy(() => import('./pages/dealer/DealerDashboard'));
const DealerTeam = lazy(() => import('./pages/dealer/DealerTeam'));
const DealerSettings = lazy(() => import('./pages/dealer/DealerSettings'));
const MyCustomers = lazy(() => import('./pages/documentation/MyCustomers'));

const Dashboard = lazy(() => import('./pages/calling-staff/Dashboard'));
const Campaigns = lazy(() => import('./pages/calling-staff/Campaigns'));
const CampaignDetail = lazy(() => import('./pages/calling-staff/CampaignDetail'));
const Templates = lazy(() => import('./pages/calling-staff/Templates'));
const RawLeads = lazy(() => import('./pages/calling-staff/RawLeads'));
const AIVoiceComingSoon = lazy(() => import('./pages/ai-voice/AIVoiceComingSoon'));

const SalesDashboard = lazy(() => import('./pages/salesperson/SalesDashboard'));
const LeadsBoard = lazy(() => import('./pages/salesperson/LeadsBoard'));
const VisitMap = lazy(() => import('./pages/salesperson/VisitMap'));
const VisitDetail = lazy(() => import('./pages/salesperson/VisitDetail'));
const SolarDesigner = lazy(() => import('./pages/salesperson/SolarDesigner'));
const LeadDetail = lazy(() => import('./pages/salesperson/LeadDetail'));
const CustomerBoard = lazy(() => import('./pages/salesperson/CustomerBoard'));

const SolarDesignerPage = lazy(() => import('./pages/solar-designer/index'));
const StudioPage = lazy(() => import('./pages/solar-designer/StudioPage'));
const DemoLanding = lazy(() => import('./pages/DemoLanding'));
const AdminSolarConfig = lazy(() => import('./pages/admin/AdminSolarConfig'));
const ProposalViewer = lazy(() => import('./pages/public/ProposalViewer'));

const AdminDashboard = lazy(() => import('./pages/admin/Dashboard'));
const TeamArchitecture = lazy(() => import('./pages/admin/TeamArchitecture'));
const DealerManagement = lazy(() => import('./pages/admin/DealerManagement'));
const UserManagement = lazy(() => import('./pages/admin/UserManagement'));
const SystemSettings = lazy(() => import('./pages/admin/SystemSettings'));
const AuditTrail = lazy(() => import('./pages/admin/AuditTrail'));
const AdminAttendance = lazy(() => import('./pages/admin/AdminAttendance'));

const ProjectHeadDashboard = lazy(() => import('./pages/project-head/Dashboard'));
const KanbanBoard = lazy(() => import('./pages/project-head/KanbanBoard'));
const TeamPerformance = lazy(() => import('./pages/project-head/TeamPerformance'));
const EscalationLog = lazy(() => import('./pages/project-head/EscalationLog'));

const DocumentationDashboard = lazy(() => import('./pages/documentation/Dashboard'));

const WarehouseDashboard = lazy(() => import('./pages/warehouse/Dashboard'));
const StockInventory = lazy(() => import('./pages/warehouse/StockInventory'));
const Pipeline = lazy(() => import('./pages/warehouse/Pipeline'));
const StockHistory = lazy(() => import('./pages/warehouse/StockHistory'));

const InstallationDashboard = lazy(() => import('./pages/installation/Dashboard'));
const InstallationMap = lazy(() => import('./pages/installation/InstallationMap'));
const InstallCustomers = lazy(() => import('./pages/installation/MyCustomers'));
const SiteSurveyForm = lazy(() => import('./pages/installation/SiteSurveyForm'));
const InstallationComplete = lazy(() => import('./pages/installation/InstallationComplete'));

const AccountantDashboard = lazy(() => import('./pages/accountant/Dashboard'));
const Receivables = lazy(() => import('./pages/accountant/Receivables'));
const InvoiceCenter = lazy(() => import('./pages/accountant/InvoiceCenter'));
const PaymentHistory = lazy(() => import('./pages/accountant/PaymentHistory'));
const PetrolClaims = lazy(() => import('./pages/accountant/PetrolClaims'));
const Payroll = lazy(() => import('./pages/accountant/Payroll'));
const TasksPage = lazy(() => import('./pages/tasks/TasksPage'));
const NotFound = lazy(() => import('./pages/NotFound'));
const CustomerPage = lazy(() => import('./pages/customer/CustomerPage'));

function getDefaultRoute(role?: string | null) {
  switch (role) {
    case 'ADMIN':
      return '/admin/dashboard';
    case 'PROJECT_HEAD':
      return '/project-head/dashboard';
    case 'DOCUMENTATION':
      return '/documentation/dashboard';
    case 'WAREHOUSE':
      return '/warehouse/dashboard';
    case 'INSTALLATION':
      return '/installation/dashboard';
    case 'ACCOUNTANT':
      return '/accountant/dashboard';
    case 'SALESPERSON':
      return '/salesperson/dashboard';
    case 'DEALER_ADMIN':
    case 'DEALER_STAFF':
      return '/dealer/dashboard';
    case 'CALLING_STAFF':
      return '/calling-staff/dashboard';
    default:
      return '/calling-staff/dashboard';
  }
}

function Login() {
  const navigate = useNavigate();
  const login = useAuthStore((s) => s.login);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form] = Form.useForm();
  const [showHelp, setShowHelp] = useState(false);
  const signedInAs = useAuthStore((s) => (s.accessToken ? s.user?.role : undefined));

  if (signedInAs) return <Navigate to={getDefaultRoute(signedInAs)} replace />;

  const handleSubmit = async (values: { email: string; password: string }) => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.post('/auth/login', {
        email: values.email,
        password: values.password
      });

      const { accessToken, refreshToken, user } = response.data;
      
      login(accessToken, refreshToken, user);
      navigate(getDefaultRoute(user.role), { replace: true });
    } catch (err: any) {
      setError(errorText(err, 'You could not be signed in. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[#F5F5F7] dark:bg-[#0B0B0D] selection:bg-[#0071E3]/15">
      <div className="w-full max-w-[380px]">
        <div className="flex flex-col items-center mb-7">
          <div className="w-11 h-11 rounded-[12px] bg-[#0071E3] flex items-center justify-center mb-3.5 text-white shadow-card">
            <Sun size={22} strokeWidth={1.75} />
          </div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
            Slar CRM
          </h1>
          <p className="text-[#6E6E73] dark:text-[#A1A1A6] mt-1 text-[13.5px] m-0">
            Sign in to your enterprise workspace
          </p>
        </div>

        <div className="bg-white dark:bg-[#1C1C1E] rounded-[12px] p-6 shadow-card dark:shadow-[0_1px_2px_rgba(0,0,0,0.3),0_0_0_1px_rgba(255,255,255,0.08)]">
          <Form form={form} layout="vertical" onFinish={handleSubmit} requiredMark={false}>
            <Form.Item label="Email Address" name="email" rules={[{ required: true, message: 'Enter your email address' }, { type: 'email', message: 'This is not a complete email address' }]}>
              <Input placeholder="name@company.com" autoComplete="email" />
            </Form.Item>
            <Form.Item label="Password" name="password" rules={[{ required: true, message: 'Enter your password' }]} className="mb-5">
              <Input.Password placeholder="Enter password" autoComplete="current-password" />
            </Form.Item>
            {error ? <Alert type="error" message={error} className="mb-4 rounded-[8px]" showIcon /> : null}
            <Button type="primary" htmlType="submit" loading={loading} block className="h-9 text-[13px] font-medium">
              <span className="inline-flex items-center gap-1.5">
                Continue to Workspace
                <ArrowRight size={15} strokeWidth={1.75} />
              </span>
            </Button>
            <div className="text-center mt-4">
              <button
                type="button"
                onClick={() => setShowHelp((open) => !open)}
                aria-expanded={showHelp}
                className="bg-transparent border-0 p-1 text-[13px] text-[#0071E3] hover:underline cursor-pointer"
              >
                Forgot password?
              </button>
              {showHelp && (
                <p className="text-[13px] text-[#6E6E73] mt-2 mb-0 text-left">
                  Ask your admin for a new password. They choose &ldquo;Reset Password&rdquo; on your account and give you a temporary one, which you change when you sign in. If you work for a dealer, ask your dealer admin.
                </p>
              )}
            </div>
          </Form>
        </div>
      </div>
    </div>
  );
}

function ProtectedRoute({ children, allowedRoles }: { children: JSX.Element; allowedRoles?: string[] }) {
  const token = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);
  const userRole = user?.role;

  if (!token) return <Navigate to="/login" replace />;

  if (user?.mustChangePassword) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] dark:bg-[#0B0B0D]">
        <ChangePasswordModal open forced />
      </div>
    );
  }

  if (allowedRoles && userRole && !allowedRoles.includes(userRole)) {
    return <Navigate to={getDefaultRoute(userRole)} replace />;
  }

  return children;
}

function RootRedirect() {
  const token = useAuthStore((s) => s.accessToken);
  const userRole = useAuthStore((s) => s.user?.role);
  return <Navigate to={token ? getDefaultRoute(userRole) : '/login'} replace />;
}

function SocketProvider({ children }: { children: React.ReactNode }) {
  useSocketNotifications();
  return <>{children}</>;
}

export default function App() {
  // The proposal a customer opens is always light, like the PDF
  const isDarkMode = useThemeStore((s) => s.isDarkMode) && !window.location.pathname.startsWith('/proposal/');

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  const appTheme = {
    algorithm: isDarkMode ? theme.darkAlgorithm : theme.defaultAlgorithm, 
    token: {
      colorPrimary: '#0071E3',
      colorPrimaryHover: '#0077ED',
      colorPrimaryActive: '#0062C4',
      borderRadius: 8,
      borderRadiusLG: 12,
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", system-ui, sans-serif',
      colorBgBase: isDarkMode ? '#0B0B0D' : '#F5F5F7',
      colorBgContainer: isDarkMode ? '#1C1C1E' : '#FFFFFF',
      colorBgElevated: isDarkMode ? '#2C2C2E' : '#FFFFFF',
      colorBorder: isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.07)',
      colorText: isDarkMode ? '#F5F5F7' : '#1D1D1F',
      colorTextSecondary: isDarkMode ? '#A1A1A6' : '#6E6E73',
      colorTextTertiary: isDarkMode ? '#A1A1A6' : '#6E6E73',
      colorTextDescription: isDarkMode ? '#A1A1A6' : '#6E6E73',
      controlHeight: 36,
      controlHeightSM: 32,
      boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03), 0 0 0 1px rgba(0, 0, 0, 0.05)',
    },
    components: {
      Layout: {
        bodyBg: isDarkMode ? '#0B0B0D' : '#F5F5F7',
        headerBg: isDarkMode ? 'rgba(28,28,30,0.82)' : 'rgba(255,255,255,0.82)',
        siderBg: isDarkMode ? '#141416' : '#FBFBFD',
      },
      Card: {
        lineWidth: 0,
        boxShadowTertiary: isDarkMode
          ? '0 1px 2px rgba(0,0,0,0.3), 0 0 0 1px rgba(255,255,255,0.08)'
          : '0 1px 2px rgba(0,0,0,0.03), 0 0 0 1px rgba(0,0,0,0.05)',
        borderRadiusOuter: 12,
      },
      Button: {
        borderRadius: 8,
        paddingInline: 14,
        controlHeight: 36,
        controlHeightSM: 32,
      },
      Menu: {
        itemBorderRadius: 8,
        itemHoverBg: isDarkMode ? 'rgba(255,255,255,0.08)' : '#F2F2F7',
        itemSelectedBg: 'rgba(0, 113, 227, 0.08)',
        itemSelectedColor: '#0071E3',
      }
    }
  };
  // Confirmations and messages are drawn outside the app, so they have to be given its colours
  ConfigProvider.config({ holderRender: (children) => <ConfigProvider theme={appTheme}>{children}</ConfigProvider> });

  return (
    <ConfigProvider theme={appTheme}>
      <PageHeaderProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <SocketProvider>
        <Suspense
          fallback={
            <div className="min-h-screen flex items-center justify-center bg-[#F5F5F7] dark:bg-[#0B0B0D]">
              <Spin size="large" />
            </div>
          }
        >
        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route path="/login" element={<Login />} />
          
          <Route
            path="/calling-staff"
            element={
              <ProtectedRoute allowedRoles={['CALLING_STAFF', 'DEALER_ADMIN', 'ADMIN']}>
                <DealerProvider>
                  <DashboardLayout />
                </DealerProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="campaigns" element={<Campaigns />} />
            <Route path="campaigns/:id" element={<CampaignDetail />} />
            <Route path="templates" element={<Templates />} />
            <Route path="raw-leads" element={<RawLeads />} />
            <Route path="ai-voice-campaigns" element={<AIVoiceComingSoon />} />
            <Route path="ai-voice-campaigns/:id" element={<AIVoiceComingSoon />} />
            <Route path="tasks" element={<TasksPage />} />
          </Route>

          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <DealerProvider>
                  <DashboardLayout />
                </DealerProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<AdminDashboard />} />
            <Route path="marketing/*" element={<Marketing />} />
            <Route path="team" element={<TeamArchitecture />} />
            <Route path="dealers" element={<DealerManagement />} />
            <Route path="users" element={<UserManagement />} />
            <Route path="settings" element={<SystemSettings />} />
            <Route path="solar-config" element={<AdminSolarConfig />} />
            <Route path="audit" element={<AuditTrail />} />
            <Route path="attendance" element={<AdminAttendance />} />
            <Route path="tasks" element={<TasksPage />} />
          </Route>

          <Route
            path="/project-head"
            element={
              <ProtectedRoute allowedRoles={['PROJECT_HEAD', 'ADMIN']}>
                <DealerProvider>
                  <DashboardLayout />
                </DealerProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<ProjectHeadDashboard />} />
            <Route path="kanban" element={<KanbanBoard />} />
            <Route path="team" element={<TeamPerformance />} />
            <Route path="escalations" element={<EscalationLog />} />
            <Route path="tasks" element={<TasksPage />} />
          </Route>

          <Route
            path="/documentation"
            element={
              <ProtectedRoute allowedRoles={['DOCUMENTATION', 'ADMIN']}>
                <DealerProvider>
                  <DashboardLayout />
                </DealerProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<DocumentationDashboard />} />
            <Route path="customers" element={<MyCustomers />} />
            <Route path="tasks" element={<TasksPage />} />
          </Route>

          <Route
            path="/warehouse"
            element={
              <ProtectedRoute allowedRoles={['WAREHOUSE', 'ADMIN']}>
                <DealerProvider>
                  <DashboardLayout />
                </DealerProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<WarehouseDashboard />} />
            <Route path="inventory" element={<StockInventory />} />
            <Route path="pipeline" element={<Pipeline />} />
            <Route path="history" element={<StockHistory />} />
            <Route path="tasks" element={<TasksPage />} />
          </Route>

          <Route
            path="/installation"
            element={
              <ProtectedRoute allowedRoles={['INSTALLATION', 'ADMIN']}>
                <DealerProvider>
                  <DashboardLayout />
                </DealerProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<InstallationDashboard />} />
            <Route path="map" element={<InstallationMap />} />
            <Route path="customers" element={<InstallCustomers />} />
            <Route path="survey/:customerId" element={<SiteSurveyForm />} />
            <Route path="complete/:customerId" element={<InstallationComplete />} />
            <Route path="tasks" element={<TasksPage />} />
          </Route>

          <Route
            path="/accountant"
            element={
              <ProtectedRoute allowedRoles={['ACCOUNTANT', 'ADMIN']}>
                <DealerProvider>
                  <DashboardLayout />
                </DealerProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<AccountantDashboard />} />
            <Route path="receivables" element={<Receivables />} />
            <Route path="invoices" element={<InvoiceCenter />} />
            <Route path="payments" element={<PaymentHistory />} />
            <Route path="petrol-claims" element={<PetrolClaims />} />
            <Route path="payroll" element={<Payroll />} />
            <Route path="attendance" element={<AdminAttendance />} />
            <Route path="tasks" element={<TasksPage />} />
          </Route>

          <Route
            path="/salesperson"
            element={
              <ProtectedRoute allowedRoles={['SALESPERSON', 'DEALER_ADMIN', 'ADMIN']}>
                <DealerProvider>
                  <SalespersonLayout />
                </DealerProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<SalesDashboard />} />
            <Route path="leads" element={<LeadsBoard />} />
            <Route path="leads/:id" element={<LeadDetail />} />
            <Route path="route" element={<VisitMap />} />
            <Route path="customer" element={<CustomerBoard />} />
            <Route path="visits/:id" element={<VisitDetail />} />
            <Route path="solar-designer" element={<SolarDesigner />} />
            <Route path="tasks" element={<TasksPage />} />
          </Route>

          <Route path="/solar-designer" element={<ProtectedRoute><SolarDesignerPage /></ProtectedRoute>} />
          <Route path="/studio/:designId?" element={<ProtectedRoute><StudioPage /></ProtectedRoute>} />
          
          {/* Development-only Demo Routes */}
          {import.meta.env.DEV && (
            <>
              <Route path="/demo" element={<DemoLanding />} />
              <Route path="/demo/solar-designer" element={<SolarDesignerPage />} />
              <Route path="/demo/studio" element={<StudioPage />} />
            </>
          )}
          
          {/* Public Proposal Viewer - No Auth Required */}
          <Route path="/proposal/view/:token" element={<ProposalViewer />} />
          {/* Public opt-out page for marketing email - No Auth Required */}
          <Route path="/unsubscribe" element={<Unsubscribe />} />
          {/* Fixed return address of the social account sign-in. It only forwards to the signed-in user's own workspace. */}
          <Route path="/marketing/social-posts/callback" element={<SocialCallback />} />

          <Route
            path="/dealer"
            element={
              <ProtectedRoute allowedRoles={['DEALER_ADMIN', 'DEALER_STAFF']}>
                <DealerProvider>
                  <DealerLayout />
                </DealerProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<DealerDashboard />} />
            <Route path="marketing/*" element={<Marketing />} />
            <Route path="my-customers" element={<CustomerBoard />} />
            <Route path="team" element={<DealerTeam />} />
            <Route path="attendance" element={<AdminAttendance />} />
            <Route path="settings" element={<DealerSettings />} />
            <Route path="tasks" element={<TasksPage />} />
          </Route>

          {/* Shared Customer Detail Page - Accessible by all authenticated users */}
          <Route
            path="/customer/:id"
            element={
              <ProtectedRoute>
                <DealerProvider>
                  <DashboardLayout />
                </DealerProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<CustomerPage />} />
          </Route>

          <Route
            path="/notifications"
            element={
              <ProtectedRoute>
                <DealerProvider>
                  <DashboardLayout />
                </DealerProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<NotificationsPage />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
        </SocketProvider>
      </BrowserRouter>
      </PageHeaderProvider>
    </ConfigProvider>
  );
}


