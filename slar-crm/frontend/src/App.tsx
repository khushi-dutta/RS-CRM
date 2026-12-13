import { useMemo, useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { ConfigProvider, theme, Form, Input, Button, Alert, Select } from 'antd';
import { ArrowRight, Sun } from 'lucide-react';
import { DashboardLayout } from './layouts/DashboardLayout';
import { PageHeaderProvider } from './components/ui/PageHeaderContext';
import { useAuthStore } from './store/authStore';
import { useThemeStore } from './store/themeStore';
import { useSocketNotifications } from './hooks/useSocketNotifications';
import NotificationsPage from './pages/notifications/NotificationsPage';
import { api } from './lib/api';

import { DealerProvider } from './context/DealerContext';
import DealerLayout from './layouts/DealerLayout';
import DealerDashboard from './pages/dealer/DealerDashboard';
import DealerTeam from './pages/dealer/DealerTeam';
import DealerSettings from './pages/dealer/DealerSettings';
import MyCustomers from './pages/documentation/MyCustomers';

import Dashboard from './pages/calling-staff/Dashboard';
import Campaigns from './pages/calling-staff/Campaigns';
import CampaignDetail from './pages/calling-staff/CampaignDetail';
import Templates from './pages/calling-staff/Templates';
import RawLeads from './pages/calling-staff/RawLeads';
import AIVoiceComingSoon from './pages/ai-voice/AIVoiceComingSoon';

import SalespersonLayout from './pages/salesperson/SalespersonLayout';
import SalesDashboard from './pages/salesperson/SalesDashboard';
import LeadsBoard from './pages/salesperson/LeadsBoard';
import VisitMap from './pages/salesperson/VisitMap';
import VisitDetail from './pages/salesperson/VisitDetail';
import SolarDesigner from './pages/salesperson/SolarDesigner';
import LeadDetail from './pages/salesperson/LeadDetail';
import VisitCalendar from './pages/salesperson/VisitCalendar';
import CustomerBoard from './pages/salesperson/CustomerBoard';

import SolarDesignerPage from './pages/solar-designer/index';
import StudioPage from './pages/solar-designer/StudioPage';
import DemoLanding from './pages/DemoLanding';
import AdminSolarConfig from './pages/admin/AdminSolarConfig';
import ProposalViewer from './pages/public/ProposalViewer';

import AdminDashboard from './pages/admin/Dashboard';
import TeamArchitecture from './pages/admin/TeamArchitecture';
import DealerManagement from './pages/admin/DealerManagement';
import UserManagement from './pages/admin/UserManagement';
import SystemSettings from './pages/admin/SystemSettings';
import AuditTrail from './pages/admin/AuditTrail';
import AdminAttendance from './pages/admin/AdminAttendance';

import ProjectHeadDashboard from './pages/project-head/Dashboard';
import KanbanBoard from './pages/project-head/KanbanBoard';
import TeamPerformance from './pages/project-head/TeamPerformance';
import EscalationLog from './pages/project-head/EscalationLog';

import DocumentationDashboard from './pages/documentation/Dashboard';

import WarehouseDashboard from './pages/warehouse/Dashboard';
import StockInventory from './pages/warehouse/StockInventory';
import Pipeline from './pages/warehouse/Pipeline';
import StockHistory from './pages/warehouse/StockHistory';

import InstallationDashboard from './pages/installation/Dashboard';
import InstallationMap from './pages/installation/InstallationMap';
import InstallCustomers from './pages/installation/MyCustomers';
import SiteSurveyForm from './pages/installation/SiteSurveyForm';
import InstallationComplete from './pages/installation/InstallationComplete';

import AccountantDashboard from './pages/accountant/Dashboard';
import Receivables from './pages/accountant/Receivables';
import InvoiceCenter from './pages/accountant/InvoiceCenter';
import PaymentHistory from './pages/accountant/PaymentHistory';
import PetrolClaims from './pages/accountant/PetrolClaims';
import Payroll from './pages/accountant/Payroll';
import TasksPage from './pages/tasks/TasksPage';
import CustomerPage from './pages/customer/CustomerPage';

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

  const presets = useMemo(
    () => ({
      admin: { email: 'admin@slarcrm.com', password: 'Password@123', role: 'ADMIN' },
      call: { email: 'calling@slarcrm.com', password: 'Password@123', role: 'CALLING_STAFF' },
      sales: { email: 'sales@slarcrm.com', password: 'Password@123', role: 'SALESPERSON' },
      project_head: { email: 'projecthead@slarcrm.com', password: 'Password@123', role: 'PROJECT_HEAD' },
      documentation: { email: 'docs@slarcrm.com', password: 'Password@123', role: 'DOCUMENTATION' },
      warehouse: { email: 'warehouse@slarcrm.com', password: 'Password@123', role: 'WAREHOUSE' },
      installation: { email: 'install@slarcrm.com', password: 'Password@123', role: 'INSTALLATION' },
      accountant: { email: 'finance@slarcrm.com', password: 'Password@123', role: 'ACCOUNTANT' },
      dealer: { email: 'dealer@slarcrm.com', password: 'Password@123', role: 'DEALER_ADMIN' },
      dealer_staff: { email: 'dealerstaff@slarcrm.com', password: 'Password@123', role: 'DEALER_STAFF' },
    }),
    []
  );

  const handleSubmit = async (values: { email: string; password: string }) => {
    setLoading(true);
    setError(null);
    try {
      // Use real authentication API
      const response = await api.post('/auth/login', {
        email: values.email,
        password: values.password
      });

      const { accessToken, refreshToken, user } = response.data;
      
      login(accessToken, refreshToken, user);
      navigate(getDefaultRoute(user.role), { replace: true });
    } catch (err: any) {
      setError(err.response?.data?.error?.message || err.message || 'Login failed');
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
          <Form form={form} layout="vertical" onFinish={handleSubmit} initialValues={presets.admin} requiredMark={false}>
            <Form.Item label="Email Address" name="email" rules={[{ required: true }, { type: 'email' }]}>
              <Input placeholder="name@company.com" />
            </Form.Item>
            <Form.Item label="Password" name="password" rules={[{ required: true }]}>
              <Input.Password placeholder="Enter password" />
            </Form.Item>
            <Form.Item label="Demo Role Preset" name="preset" className="mb-5">
              <Select
                className="w-full"
                defaultValue="admin"
                options={[
                  { value: 'admin', label: 'Admin Access' },
                  { value: 'call', label: 'Calling Staff' },
                  { value: 'sales', label: 'Salesperson' },
                  { value: 'project_head', label: 'Project Head' },
                  { value: 'documentation', label: 'Documentation' },
                  { value: 'warehouse', label: 'Warehouse Team' },
                  { value: 'installation', label: 'Installation Crew' },
                  { value: 'accountant', label: 'Finance & Accounting' },
                  { value: 'dealer', label: 'Dealer Admin' },
                  { value: 'dealer_staff', label: 'Dealer Staff' },
                ]}
                onChange={(value) => form.setFieldsValue({
                  email: presets[value as keyof typeof presets].email,
                  password: presets[value as keyof typeof presets].password
                })}
              />
            </Form.Item>
            {error ? <Alert type="error" message={error} className="mb-4 rounded-[8px]" showIcon /> : null}
            <Button type="primary" htmlType="submit" loading={loading} block className="h-9 text-[13px] font-medium">
              <span className="inline-flex items-center gap-1.5">
                Continue to Workspace
                <ArrowRight size={15} strokeWidth={1.75} />
              </span>
            </Button>
          </Form>
        </div>
      </div>
    </div>
  );
}

function ProtectedRoute({ children, allowedRoles }: { children: JSX.Element; allowedRoles?: string[] }) {
  const token = useAuthStore((s) => s.accessToken);
  const userRole = useAuthStore((s) => s.user?.role);

  if (!token) return <Navigate to="/login" replace />;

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
  const { isDarkMode } = useThemeStore();

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  return (
    <ConfigProvider 
      theme={{ 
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
      }}
    >
      <PageHeaderProvider>
      <BrowserRouter>
        <SocketProvider>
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
            <Route path="solar-config" element={<AdminSolarConfig />} />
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
            <Route path="team" element={<TeamArchitecture />} />
            <Route path="dealers" element={<DealerManagement />} />
            <Route path="users" element={<UserManagement />} />
            <Route path="settings" element={<SystemSettings />} />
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
          
          {/* Public Demo Routes - No Auth Required */}
          <Route path="/demo" element={<DemoLanding />} />
          <Route path="/demo/solar-designer" element={<SolarDesignerPage />} />
          <Route path="/demo/studio" element={<StudioPage />} />
          
          {/* Public Proposal Viewer - No Auth Required */}
          <Route path="/proposal/view/:token" element={<ProposalViewer />} />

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
            <Route path="my-customers" element={<CustomerBoard />} />
            <Route path="team" element={<DealerTeam />} />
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

          <Route path="*" element={<RootRedirect />} />
        </Routes>
        </SocketProvider>
      </BrowserRouter>
      </PageHeaderProvider>
    </ConfigProvider>
  );
}


