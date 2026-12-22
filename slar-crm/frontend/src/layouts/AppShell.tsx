import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Outlet, useLocation } from 'react-router-dom';
import { Dropdown, Modal, Tooltip, message } from 'antd';
import {
  LayoutDashboard,
  Megaphone,
  FileText,
  Users,
  Bell,
  LogOut,
  Sun,
  Moon,
  Phone,
  MapPin,
  Building2,
  ShieldCheck,
  Settings,
  CheckSquare,
  Compass,
  Layers,
  BarChart3,
  AlertTriangle,
  Package,
  Truck,
  History,
  IndianRupee,
  Receipt,
  CreditCard,
  Fuel,
  Wallet,
  Zap,
  Clock,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ChevronRight,
  ChevronUp,
  UserCog,
  FileSpreadsheet,
  Menu as MenuIcon,
  X,
  KeyRound,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';
import { useDealer } from '../context/DealerContext';
import { NotificationPanel } from '../components/NotificationPanel';
import { ChangePasswordModal } from '../components/ChangePasswordModal';
import { useNotificationStore } from '../store/notificationStore';
import { usePageHeaderContext } from '../components/ui/PageHeaderContext';
import { useIsPhone } from '../hooks/useIsPhone';
import { Badge } from '../components/ui/Badge';
import { signOut } from '../lib/api';
import backendApi from '../lib/axios';
import { useMarketingNav } from '../marketing/navigation';

export interface NavItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  badge?: string | number;
  matchPrefix?: boolean;
}

export interface NavGroup {
  group: string;
  items: NavItem[];
}

const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Admin',
  CALLING_STAFF: 'Calling Ops',
  SALESPERSON: 'Sales Rep',
  PROJECT_HEAD: 'Project Head',
  DOCUMENTATION: 'Documentation',
  WAREHOUSE: 'Warehouse Ops',
  INSTALLATION: 'Field Install',
  ACCOUNTANT: 'Finance',
  DEALER_ADMIN: 'Dealer Manager',
  DEALER_STAFF: 'Dealer Staff',
};

const ROUTE_TITLES: Record<string, { module: string; title: string }> = {
  '/admin/dashboard': { module: 'Admin', title: 'Console Overview' },
  '/admin/attendance': { module: 'Admin', title: 'Attendance Logs' },
  '/admin/team': { module: 'Admin', title: 'Team Architecture' },
  '/admin/dealers': { module: 'Admin', title: 'Dealer Network' },
  '/admin/users': { module: 'Admin', title: 'User Management' },
  '/admin/settings': { module: 'Admin', title: 'System Settings' },
  '/admin/solar-config': { module: 'Admin', title: 'Solar Configuration' },
  '/admin/audit': { module: 'Admin', title: 'Audit Trail' },
  '/admin/tasks': { module: 'Admin', title: 'Tasks' },

  '/calling-staff/dashboard': { module: 'Calling', title: 'Calling Overview' },
  '/calling-staff/campaigns': { module: 'Calling', title: 'Campaigns' },
  '/calling-staff/templates': { module: 'Calling', title: 'Message Templates' },
  '/calling-staff/raw-leads': { module: 'Calling', title: 'Raw Leads' },
  '/calling-staff/ai-voice-campaigns': { module: 'Calling', title: 'AI Voice Campaigns' },
  '/calling-staff/tasks': { module: 'Calling', title: 'Tasks' },

  '/salesperson/dashboard': { module: 'Sales', title: 'Sales Overview' },
  '/salesperson/leads': { module: 'Sales', title: 'Leads Pipeline' },
  '/salesperson/route': { module: 'Sales', title: "Today's Route" },
  '/salesperson/customer': { module: 'Sales', title: 'Customers' },
  '/salesperson/solar-designer': { module: 'Sales', title: 'Solar Designer' },
  '/salesperson/tasks': { module: 'Sales', title: 'Tasks' },

  '/project-head/dashboard': { module: 'Operations', title: 'Operations Overview' },
  '/project-head/kanban': { module: 'Operations', title: 'Fulfillment Pipeline' },
  '/project-head/team': { module: 'Operations', title: 'Team Performance' },
  '/project-head/escalations': { module: 'Operations', title: 'Escalation Log' },
  '/project-head/tasks': { module: 'Operations', title: 'Tasks' },

  '/documentation/dashboard': { module: 'Documentation', title: 'Documentation Overview' },
  '/documentation/customers': { module: 'Documentation', title: 'Customer Checklists' },
  '/documentation/tasks': { module: 'Documentation', title: 'Tasks' },

  '/warehouse/dashboard': { module: 'Warehouse', title: 'Warehouse Overview' },
  '/warehouse/inventory': { module: 'Warehouse', title: 'Stock Inventory' },
  '/warehouse/pipeline': { module: 'Warehouse', title: 'Dispatch Pipeline' },
  '/warehouse/history': { module: 'Warehouse', title: 'Stock History' },
  '/warehouse/tasks': { module: 'Warehouse', title: 'Tasks' },

  '/installation/dashboard': { module: 'Installation', title: 'Installation Overview' },
  '/installation/map': { module: 'Installation', title: "Today's Route Map" },
  '/installation/customers': { module: 'Installation', title: 'Assigned Sites' },
  '/installation/tasks': { module: 'Installation', title: 'Tasks' },

  '/accountant/dashboard': { module: 'Finance', title: 'Financial Overview' },
  '/accountant/receivables': { module: 'Finance', title: 'Receivables' },
  '/accountant/invoices': { module: 'Finance', title: 'Invoice Center' },
  '/accountant/payments': { module: 'Finance', title: 'Payment History' },
  '/accountant/petrol-claims': { module: 'Finance', title: 'Petrol Claims' },
  '/accountant/payroll': { module: 'Finance', title: 'Staff Payroll' },
  '/accountant/attendance': { module: 'Finance', title: 'Attendance & Leave' },
  '/accountant/tasks': { module: 'Finance', title: 'Tasks' },

  '/dealer/dashboard': { module: 'Dealer Portal', title: 'Overview' },
  '/dealer/my-customers': { module: 'Dealer Portal', title: 'Customers' },
  '/dealer/attendance': { module: 'Dealer Portal', title: 'Attendance & Leave' },
  '/dealer/team': { module: 'Dealer Portal', title: 'Team Members' },
  '/dealer/settings': { module: 'Dealer Portal', title: 'Company Profile' },
  '/dealer/tasks': { module: 'Dealer Portal', title: 'Tasks' },

  '/notifications': { module: 'Workspace', title: 'Notifications' },
};

function getGroupedNav(role?: string, unreadCount = 0): NavGroup[] {
  const iconProps = { size: 18, strokeWidth: 1.5 };

  switch (role) {
    case 'ADMIN':
      return [
        {
          group: 'Workspace',
          items: [
            { key: '/admin/dashboard', label: 'Overview', icon: <LayoutDashboard {...iconProps} /> },
            { key: '/admin/tasks', label: 'Tasks', icon: <CheckSquare {...iconProps} /> },
          ],
        },
        {
          group: 'Organization',
          items: [
            { key: '/admin/users', label: 'Users', icon: <Users {...iconProps} /> },
            { key: '/admin/team', label: 'Team Structure', icon: <UserCog {...iconProps} /> },
            { key: '/admin/dealers', label: 'Dealers', icon: <Building2 {...iconProps} /> },
            { key: '/admin/attendance', label: 'Attendance', icon: <Clock {...iconProps} /> },
          ],
        },
        {
          group: 'Governance',
          items: [
            { key: '/admin/audit', label: 'Audit Trail', icon: <ShieldCheck {...iconProps} /> },
            { key: '/admin/solar-config', label: 'Solar Configuration', icon: <Zap {...iconProps} /> },
            { key: '/admin/settings', label: 'Settings', icon: <Settings {...iconProps} /> },
          ],
        },
      ];

    case 'PROJECT_HEAD':
      return [
        {
          group: 'Operations',
          items: [
            { key: '/project-head/dashboard', label: 'Overview', icon: <LayoutDashboard {...iconProps} /> },
            { key: '/project-head/kanban', label: 'Fulfillment Pipeline', icon: <Layers {...iconProps} /> },
            { key: '/project-head/team', label: 'Team Workload', icon: <BarChart3 {...iconProps} /> },
            { key: '/project-head/escalations', label: 'Escalations', icon: <AlertTriangle {...iconProps} /> },
          ],
        },
        {
          group: 'Workspace',
          items: [{ key: '/project-head/tasks', label: 'Tasks', icon: <CheckSquare {...iconProps} /> }],
        },
      ];

    case 'DOCUMENTATION':
      return [
        {
          group: 'Compliance',
          items: [
            { key: '/documentation/dashboard', label: 'Overview', icon: <LayoutDashboard {...iconProps} /> },
            { key: '/documentation/customers', label: 'Customers', icon: <FileText {...iconProps} /> },
          ],
        },
        {
          group: 'Workspace',
          items: [{ key: '/documentation/tasks', label: 'Tasks', icon: <CheckSquare {...iconProps} /> }],
        },
      ];

    case 'WAREHOUSE':
      return [
        {
          group: 'Inventory & Dispatch',
          items: [
            { key: '/warehouse/dashboard', label: 'Overview', icon: <LayoutDashboard {...iconProps} /> },
            { key: '/warehouse/inventory', label: 'Stock Inventory', icon: <Package {...iconProps} /> },
            { key: '/warehouse/pipeline', label: 'Dispatch Pipeline', icon: <Truck {...iconProps} /> },
            { key: '/warehouse/history', label: 'Stock History', icon: <History {...iconProps} /> },
          ],
        },
        {
          group: 'Workspace',
          items: [{ key: '/warehouse/tasks', label: 'Tasks', icon: <CheckSquare {...iconProps} /> }],
        },
      ];

    case 'INSTALLATION':
      return [
        {
          group: 'Field Execution',
          items: [
            { key: '/installation/dashboard', label: 'Overview', icon: <LayoutDashboard {...iconProps} /> },
            { key: '/installation/map', label: "Today's Route", icon: <Compass {...iconProps} /> },
            { key: '/installation/customers', label: 'My Customers', icon: <Users {...iconProps} /> },
          ],
        },
        {
          group: 'Workspace',
          items: [{ key: '/installation/tasks', label: 'Tasks', icon: <CheckSquare {...iconProps} /> }],
        },
      ];

    case 'ACCOUNTANT':
      return [
        {
          group: 'Billing & Ledger',
          items: [
            { key: '/accountant/dashboard', label: 'Overview', icon: <LayoutDashboard {...iconProps} /> },
            { key: '/accountant/receivables', label: 'Receivables', icon: <IndianRupee {...iconProps} /> },
            { key: '/accountant/invoices', label: 'Invoices', icon: <Receipt {...iconProps} /> },
            { key: '/accountant/payments', label: 'Payment History', icon: <CreditCard {...iconProps} /> },
          ],
        },
        {
          group: 'Expenses & Payroll',
          items: [
            { key: '/accountant/petrol-claims', label: 'Petrol Claims', icon: <Fuel {...iconProps} /> },
            { key: '/accountant/payroll', label: 'Staff Payroll', icon: <Wallet {...iconProps} /> },
            { key: '/accountant/attendance', label: 'Attendance & Leave', icon: <Clock {...iconProps} /> },
            { key: '/accountant/tasks', label: 'Tasks', icon: <CheckSquare {...iconProps} /> },
          ],
        },
      ];

    case 'SALESPERSON':
      return [
        {
          group: 'Sales Pipeline',
          items: [
            { key: '/salesperson/dashboard', label: 'Overview', icon: <LayoutDashboard {...iconProps} /> },
            { key: '/salesperson/leads', label: 'My Leads', icon: <Users {...iconProps} />, matchPrefix: true },
            { key: '/salesperson/route', label: 'Sales Route', icon: <Compass {...iconProps} /> },
            { key: '/salesperson/customer', label: 'Customers', icon: <Building2 {...iconProps} /> },
          ],
        },
        {
          group: 'Tools & Tasks',
          items: [
            { key: '/salesperson/solar-designer', label: 'Solar Designer', icon: <Sun {...iconProps} /> },
            { key: '/salesperson/tasks', label: 'Tasks', icon: <CheckSquare {...iconProps} /> },
          ],
        },
      ];

    case 'DEALER_ADMIN':
      return [
        {
          group: 'Portal',
          items: [
            { key: '/dealer/dashboard', label: 'Overview', icon: <LayoutDashboard {...iconProps} /> },
            { key: '/dealer/my-customers', label: 'Customers', icon: <Users {...iconProps} /> },
            { key: '/dealer/team', label: 'Manage Team', icon: <UserCog {...iconProps} /> },
            { key: '/dealer/attendance', label: 'Attendance', icon: <Clock {...iconProps} /> },
            { key: '/dealer/settings', label: 'Company', icon: <Settings {...iconProps} /> },
          ],
        },
        {
          group: 'Sales',
          items: [
            { key: '/salesperson/leads', label: 'Leads', icon: <FileText {...iconProps} />, matchPrefix: true },
            { key: '/salesperson/route', label: 'Sales Route', icon: <Compass {...iconProps} /> },
          ],
        },
        {
          group: 'Calling',
          items: [
            { key: '/calling-staff/raw-leads', label: 'Raw Leads', icon: <Phone {...iconProps} /> },
            { key: '/calling-staff/campaigns', label: 'Campaigns', icon: <Megaphone {...iconProps} />, matchPrefix: true },
            { key: '/calling-staff/templates', label: 'Templates', icon: <FileSpreadsheet {...iconProps} /> },
          ],
        },
        {
          group: 'Workspace',
          items: [{ key: '/dealer/tasks', label: 'Tasks', icon: <CheckSquare {...iconProps} /> }],
        },
      ];

    case 'DEALER_STAFF':
      return [
        {
          group: 'Portal',
          items: [
            { key: '/dealer/dashboard', label: 'Overview', icon: <LayoutDashboard {...iconProps} /> },
            { key: '/dealer/my-customers', label: 'Customers', icon: <Users {...iconProps} /> },
          ],
        },
        {
          group: 'Workspace',
          items: [{ key: '/dealer/tasks', label: 'Tasks', icon: <CheckSquare {...iconProps} /> }],
        },
      ];

    case 'CALLING_STAFF':
    default:
      return [
        {
          group: 'Outreach',
          items: [
            { key: '/calling-staff/dashboard', label: 'Overview', icon: <LayoutDashboard {...iconProps} /> },
            { key: '/calling-staff/campaigns', label: 'Campaigns', icon: <Megaphone {...iconProps} />, matchPrefix: true },
            { key: '/calling-staff/raw-leads', label: 'Raw Leads', icon: <Users {...iconProps} /> },
            { key: '/calling-staff/templates', label: 'Templates', icon: <FileSpreadsheet {...iconProps} /> },
            { key: '/calling-staff/ai-voice-campaigns', label: 'AI Voice', icon: <Phone {...iconProps} />, badge: 'Beta' },
          ],
        },
        {
          group: 'Workspace',
          items: [
            { key: '/calling-staff/tasks', label: 'Tasks', icon: <CheckSquare {...iconProps} />, badge: unreadCount > 0 ? undefined : undefined },
          ],
        },
      ];
  }
}

function resolveRouteMeta(pathname: string) {
  if (ROUTE_TITLES[pathname]) return ROUTE_TITLES[pathname];
  if (pathname.startsWith('/customer/')) return { module: 'Customers', title: 'Customer Record' };
  if (pathname.startsWith('/salesperson/leads/')) return { module: 'Sales', title: 'Lead Detail' };
  if (pathname.startsWith('/salesperson/visits/')) return { module: 'Sales', title: 'Visit Detail' };
  if (pathname.startsWith('/calling-staff/campaigns/')) return { module: 'Calling', title: 'Campaign Detail' };
  if (pathname.startsWith('/installation/survey/')) return { module: 'Installation', title: 'Site Survey' };
  if (pathname.startsWith('/installation/complete/')) return { module: 'Installation', title: 'Complete Installation' };
  return { module: 'Workspace', title: 'Overview' };
}

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

export const AppShell: React.FC<{ roleBadgeOverride?: string }> = ({ roleBadgeOverride }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuthStore();
  const { isDarkMode, toggleTheme } = useThemeStore();
  const isPhone = useIsPhone();
  const { settings, loading } = useDealer();
  const { unreadCount, load: loadNotifications } = useNotificationStore();
  const { config: pageHeader } = usePageHeaderContext();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notificationPanelVisible, setNotificationPanelVisible] = useState(false);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  useEffect(() => {
    if (user) {
      loadNotifications().catch((error) => console.error('Error fetching initial notifications:', error));
    }
  }, [user, loadNotifications]);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Close mobile nav on route change
  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  const marketing = useMarketingNav();
  const navGroups = useMemo(() => [...getGroupedNav(user?.role, unreadCount), ...marketing], [user?.role, unreadCount, marketing]);
  const flatNavItems = useMemo(() => navGroups.flatMap((g) => g.items), [navGroups]);

  const filteredQuickResults = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    if (!q) return flatNavItems;
    return flatNavItems.filter(
      (item) => item.label.toLowerCase().includes(q) || item.key.toLowerCase().includes(q)
    );
  }, [flatNavItems, cmdQuery]);

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-[#F5F5F7] dark:bg-[#0B0B0D]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-[#0071E3] border-t-transparent animate-spin" />
          <span className="text-[13px] font-medium text-[#6E6E73]">Loading workspace...</span>
        </div>
      </div>
    );
  }

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  const handleMarkAttendance = () => {
    if (!navigator.geolocation) {
      message.error('Geolocation is not supported by your browser');
      return;
    }
    setAttendanceLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const { latitude, longitude } = position.coords;
          const res = await backendApi.post('/attendance/mark', { lat: latitude, lng: longitude });
          if (res.data.success) {
            message.success(res.data.message);
          } else {
            message.error(res.data.message);
          }
        } catch (error: any) {
          message.error(
            error.response?.data?.message ||
              'Failed to mark attendance. Ensure you are within 200m of office or site.'
          );
        } finally {
          setAttendanceLoading(false);
        }
      },
      () => {
        setAttendanceLoading(false);
        message.error('Please allow location access to mark attendance');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const routeMeta = resolveRouteMeta(location.pathname);
  const breadcrumbs = pageHeader.breadcrumbs || [routeMeta.module, routeMeta.title];
  const pageTitle = pageHeader.title || routeMeta.title;
  const companyName = settings?.companyName || 'Slar CRM';
  const companyInitials = companyName
    .split(' ')
    .slice(0, 2)
    .map((w: string) => w[0])
    .join('')
    .toUpperCase();
  const roleLabel = roleBadgeOverride || ROLE_LABELS[user?.role || ''] || user?.role?.replace(/_/g, ' ') || 'Member';
  const userInitials = (user?.name || 'U')
    .split(' ')
    .slice(0, 2)
    .map((w: string) => w[0])
    .join('')
    .toUpperCase();

  const isItemActive = (item: NavItem) => {
    if (location.pathname === item.key) return true;
    if (item.matchPrefix && location.pathname.startsWith(item.key + '/')) return true;
    return false;
  };

  const renderSidebarContent = (isMobile = false) => {
    const compact = !isMobile && collapsed;
    return (
      <div className="flex flex-col h-full bg-[#FBFBFD] dark:bg-[#141416] border-r border-[rgba(0,0,0,0.07)] dark:border-white/10 select-none">
        {/* Top Workspace Switcher + Collapse */}
        <div
          className={`h-[56px] shrink-0 flex items-center border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 ${
            compact ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => navigate('/')}
            aria-label={`${companyName}, go to the start page`}
            className="flex items-center gap-2.5 min-w-0 bg-transparent border-0 p-0 cursor-pointer text-left"
          >
            <div className="w-8 h-8 rounded-[8px] bg-[#0071E3] text-white font-semibold text-[12px] flex items-center justify-center shrink-0 tracking-tight">
              {companyInitials || 'SC'}
            </div>
            {!compact && (
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate leading-tight">
                  {companyName}
                </div>
                <div className="mt-0.5">
                  <span className="inline-flex items-center px-1.5 py-[1px] rounded-[4px] bg-[#F2F2F7] dark:bg-white/10 text-[10.5px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                    {roleLabel}
                  </span>
                </div>
              </div>
            )}
          </button>

          {!isMobile && !compact && (
            <Tooltip title="Collapse sidebar">
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[#86868B] hover:text-[#1D1D1F] hover:bg-[#F2F2F7] dark:hover:bg-white/10 border-0 bg-transparent cursor-pointer transition-colors"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose size={16} strokeWidth={1.5} />
              </button>
            </Tooltip>
          )}
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="w-10 h-10 rounded-[8px] flex items-center justify-center text-[#6E6E73] hover:bg-[#F2F2F7] dark:hover:bg-white/10 border-0 bg-transparent cursor-pointer"
              aria-label="Close menu"
            >
              <X size={18} strokeWidth={1.5} />
            </button>
          )}
        </div>

        {/* Expand button when collapsed */}
        {compact && (
          <div className="px-2 pt-3 flex justify-center">
            <Tooltip title="Expand sidebar" placement="right">
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                className="w-9 h-8 rounded-[8px] flex items-center justify-center text-[#86868B] hover:text-[#1D1D1F] hover:bg-[#F2F2F7] dark:hover:bg-white/10 border-0 bg-transparent cursor-pointer transition-colors"
                aria-label="Expand sidebar"
              >
                <PanelLeftOpen size={16} strokeWidth={1.5} />
              </button>
            </Tooltip>
          </div>
        )}

        {/* Middle Grouped Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navGroups.map((group) => (
            <div key={group.group}>
              {!compact && (
                <div className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#86868B]">
                  {group.group}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isItemActive(item);
                  const navBtn = (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => navigate(item.key)}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      className={[
                        'w-full flex items-center gap-2.5 rounded-[8px] border-0 cursor-pointer transition-colors duration-150 text-left',
                        compact ? 'justify-center h-9 px-0' : 'h-11 lg:h-9 px-2.5',
                        active
                          ? 'bg-[rgba(0,113,227,0.08)] text-[#0071E3] font-medium'
                          : 'bg-transparent text-[#6E6E73] dark:text-[#A1A1A6] hover:bg-[#F2F2F7] dark:hover:bg-white/10 hover:text-[#1D1D1F] dark:hover:text-white font-normal',
                      ].join(' ')}
                    >
                      <span className="shrink-0 flex items-center justify-center">{item.icon}</span>
                      {!compact && (
                        <>
                          <span className="flex-1 text-[13.5px] truncate">{item.label}</span>
                          {item.badge !== undefined && (
                            <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-[#F2F2F7] dark:bg-white/10 text-[#6E6E73] dark:text-[#A1A1A6] tabular-nums">
                              {item.badge}
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  );

                  return compact ? (
                    <Tooltip key={item.key} title={item.label} placement="right">
                      {navBtn}
                    </Tooltip>
                  ) : (
                    navBtn
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom User Profile Pill + Preferences */}
        <div className="shrink-0 p-3 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10 space-y-2">
          {!compact && (
            <button
              type="button"
              onClick={handleMarkAttendance}
              disabled={attendanceLoading}
              className="w-full h-8 px-2.5 rounded-[8px] flex items-center justify-between text-[12.5px] font-medium bg-[#F2F2F7] dark:bg-white/10 hover:bg-[#E8E8ED] dark:hover:bg-white/15 text-[#1D1D1F] dark:text-[#F5F5F7] border-0 cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-2 truncate">
                <MapPin size={14} strokeWidth={1.75} className="text-[#0071E3] shrink-0" />
                <span className="truncate">{attendanceLoading ? 'Checking GPS...' : 'Mark Attendance'}</span>
              </span>
            </button>
          )}

          <Dropdown
            trigger={['click']}
            placement="topRight"
            menu={{
              items: [
                {
                  key: 'role',
                  disabled: true,
                  label: (
                    <div className="py-0.5">
                      <div className="text-[12.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">{user?.name || 'User'}</div>
                      <div className="text-[11px] text-[#6E6E73]">{roleLabel}</div>
                    </div>
                  ),
                },
                { type: 'divider' },
                {
                  key: 'attendance',
                  icon: <MapPin size={14} strokeWidth={1.5} />,
                  label: 'Mark Attendance',
                  onClick: handleMarkAttendance,
                },
                {
                  key: 'theme',
                  icon: isDarkMode ? <Sun size={14} strokeWidth={1.5} /> : <Moon size={14} strokeWidth={1.5} />,
                  label: isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode',
                  onClick: toggleTheme,
                },
                {
                  key: 'notifications',
                  icon: <Bell size={14} strokeWidth={1.5} />,
                  label: 'All Notifications',
                  onClick: () => navigate('/notifications'),
                },
                {
                  key: 'change-password',
                  icon: <KeyRound size={14} strokeWidth={1.5} />,
                  label: 'Change Password',
                  onClick: () => setChangePasswordOpen(true),
                },
                { type: 'divider' },
                {
                  key: 'logout',
                  danger: true,
                  icon: <LogOut size={14} strokeWidth={1.5} />,
                  label: 'Sign Out',
                  onClick: handleLogout,
                },
              ],
            }}
          >
            <button
              type="button"
              aria-label={`${user?.name || 'User'}, account menu`}
              className={[
                'w-full flex items-center gap-2.5 p-1.5 rounded-[8px] bg-transparent hover:bg-[#F2F2F7] dark:hover:bg-white/10 border-0 cursor-pointer transition-colors text-left',
                compact ? 'justify-center' : '',
              ].join(' ')}
            >
              <div className="w-8 h-8 rounded-full bg-[#EAF3FF] text-[#0071E3] font-semibold text-[12px] flex items-center justify-center shrink-0">
                {userInitials}
              </div>
              {!compact && (
                <>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate leading-tight">
                      {user?.name || 'User'}
                    </div>
                    <div className="text-[11px] text-[#6E6E73] truncate leading-tight mt-0.5">
                      {roleLabel}
                    </div>
                  </div>
                  <ChevronUp size={14} strokeWidth={1.5} className="text-[#86868B] shrink-0" />
                </>
              )}
            </button>
          </Dropdown>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-[#F5F5F7] dark:bg-[#0B0B0D] text-[#1D1D1F] dark:text-[#F5F5F7] overflow-x-clip">
      {/* Desktop Persistent Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 z-30 ${
          collapsed ? 'w-[68px]' : 'w-[240px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-[2px]"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-[240px] h-full z-10 shadow-drawer">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky 56px Top Contextual Header */}
        <header className="sticky top-0 z-20 h-[56px] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 glass-panel">
          {/* Left: Mobile menu toggle + Breadcrumb + Page Title */}
          <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden w-10 h-10 sm:w-8 sm:h-8 rounded-[8px] flex items-center justify-center text-[#1D1D1F] dark:text-white hover:bg-[#F2F2F7] dark:hover:bg-white/10 border-0 bg-transparent cursor-pointer shrink-0"
              aria-label="Open navigation"
            >
              <MenuIcon size={18} strokeWidth={1.5} />
            </button>

            <div className="min-w-0 flex items-center gap-2">
              <div className="hidden sm:flex items-center gap-1.5 text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] min-w-0 whitespace-nowrap">
                {breadcrumbs.map((crumb, idx) => (
                  <React.Fragment key={`${crumb}-${idx}`}>
                    {idx > 0 && <ChevronRight size={13} strokeWidth={1.5} className="text-[#86868B] shrink-0" />}
                    <span
                      className={
                        idx === breadcrumbs.length - 1
                          ? 'font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate'
                          : 'shrink-0'
                      }
                    >
                      {crumb}
                    </span>
                  </React.Fragment>
                ))}
                {pageHeader.entityId && (
                  <>
                    <ChevronRight size={13} strokeWidth={1.5} className="text-[#86868B] shrink-0" />
                    <span className="font-mono text-[11.5px] px-1.5 py-0.5 rounded bg-[#F2F2F7] dark:bg-white/10 text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                      {pageHeader.entityId}
                    </span>
                  </>
                )}
              </div>
              <span className="sm:hidden text-[15px] leading-[1.2] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7] line-clamp-2 break-words">
                {pageTitle}
              </span>
            </div>
          </div>

          {/* Center/Right: Cmd+K Search + Notification Bell + Single Primary Action */}
          <div className="flex items-center gap-0.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden md:flex items-center justify-between w-[190px] lg:w-[260px] h-8 px-3 rounded-[8px] bg-[#F2F2F7] dark:bg-white/10 hover:bg-[#E8E8ED] dark:hover:bg-white/15 border border-transparent text-[#6E6E73] dark:text-[#A1A1A6] text-[12.5px] cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-2 truncate">
                <Search size={14} strokeWidth={1.5} />
                <span>Quick search...</span>
              </span>
              <kbd className="text-[11px] font-sans font-medium px-1.5 py-0.5 rounded bg-white dark:bg-[#2C2C2E] text-[#6E6E73] dark:text-[#A1A1A6] shadow-[0_1px_1px_rgba(0,0,0,0.06)]">
                {IS_MAC ? '⌘K' : 'Ctrl K'}
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="md:hidden w-10 h-10 sm:w-8 sm:h-8 rounded-[8px] flex items-center justify-center text-[#6E6E73] hover:bg-[#F2F2F7] dark:hover:bg-white/10 border-0 bg-transparent cursor-pointer"
              aria-label="Quick search"
            >
              <Search size={17} strokeWidth={1.5} />
            </button>

            <Tooltip title="Notifications">
              <button
                type="button"
                onClick={() => setNotificationPanelVisible(true)}
                className="relative w-10 h-10 sm:w-8 sm:h-8 rounded-[8px] flex items-center justify-center text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-[#F2F2F7] dark:hover:bg-white/10 border-0 bg-transparent cursor-pointer transition-colors"
                aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
              >
                <Bell size={17} strokeWidth={1.5} />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#0071E3] text-white text-[10px] font-semibold leading-4 text-center tabular-nums">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>
            </Tooltip>

            {pageHeader.primaryAction && !isPhone && (
              <div className="flex items-center">{pageHeader.primaryAction}</div>
            )}
          </div>
        </header>

        {/* Outer Page Canvas (24px padding) */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1480px] w-full min-w-0 mx-auto">
          {/* On a phone the action gets its own line, so that the page title fits in the header */}
          {pageHeader.primaryAction && isPhone && (
            <div className="flex flex-wrap items-center gap-2 mb-4">{pageHeader.primaryAction}</div>
          )}
          <Outlet />
        </main>
      </div>

      {/* Cmd+K Quick Navigation & Search Palette */}
      <Modal
        open={cmdOpen}
        onCancel={() => setCmdOpen(false)}
        footer={null}
        closable={false}
        width={520}
        styles={{ body: { padding: 0 } }}
      >
        <div className="-mx-4 sm:-mx-6 -my-4 sm:-my-5">
          <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10">
            <Search size={16} strokeWidth={1.5} className="text-[#86868B] shrink-0" />
            <input
              autoFocus
              value={cmdQuery}
              onChange={(e) => setCmdQuery(e.target.value)}
              placeholder="Jump to a module, view, or action..."
              className="flex-1 bg-transparent border-0 outline-none text-[14px] text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B]"
            />
            <span className="text-[11px] text-[#86868B] px-1.5 py-0.5 rounded bg-[#F2F2F7] dark:bg-white/10">
              ESC
            </span>
          </div>

          <div className="max-h-[340px] overflow-y-auto p-2">
            <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#86868B]">
              Navigation
            </div>
            {filteredQuickResults.length === 0 ? (
              <div className="py-8 text-center text-[13px] text-[#6E6E73]">
                No matching views found.
              </div>
            ) : (
              filteredQuickResults.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    navigate(item.key);
                    setCmdOpen(false);
                    setCmdQuery('');
                  }}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-[8px] bg-transparent hover:bg-[#F2F2F7] dark:hover:bg-white/10 border-0 cursor-pointer text-left transition-colors"
                >
                  <span className="flex items-center gap-2.5 text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    <span className="text-[#6E6E73]">{item.icon}</span>
                    {item.label}
                  </span>
                  <span className="text-[11.5px] text-[#86868B] font-mono">{item.key}</span>
                </button>
              ))
            )}

            <div className="px-2.5 pt-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#86868B]">
              Quick Actions
            </div>
            <button
              type="button"
              onClick={() => {
                setCmdOpen(false);
                handleMarkAttendance();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[8px] bg-transparent hover:bg-[#F2F2F7] dark:hover:bg-white/10 border-0 cursor-pointer text-left text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              <MapPin size={16} strokeWidth={1.5} className="text-[#0071E3]" />
              Mark Geo-Attendance
            </button>
            <button
              type="button"
              onClick={() => {
                setCmdOpen(false);
                navigate('/notifications');
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[8px] bg-transparent hover:bg-[#F2F2F7] dark:hover:bg-white/10 border-0 cursor-pointer text-left text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              <Bell size={16} strokeWidth={1.5} className="text-[#6E6E73]" />
              View All Notifications
              {unreadCount > 0 && <Badge variant="info" dot={false}>{unreadCount} unread</Badge>}
            </button>
          </div>
        </div>
      </Modal>

      <NotificationPanel
        visible={notificationPanelVisible}
        onClose={() => setNotificationPanelVisible(false)}
      />

      <ChangePasswordModal
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />
    </div>
  );
};
