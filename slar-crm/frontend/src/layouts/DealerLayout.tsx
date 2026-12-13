import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { AppShell } from './AppShell';
import { Button } from '../components/ui/Button';

export const DealerLayout: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuthStore();

  if (user?.role !== 'DEALER_ADMIN' && user?.role !== 'DEALER_STAFF') {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-[#F5F5F7] dark:bg-[#0B0B0D] text-center p-6">
        <div className="bg-white dark:bg-[#1C1C1E] rounded-[12px] p-8 shadow-card max-w-sm w-full flex flex-col items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-[#FEECEC] text-[#B91C1C] flex items-center justify-center">
            <Shield size={20} strokeWidth={1.75} />
          </div>
          <h1 className="text-[18px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0">Access Restricted</h1>
          <p className="text-[13.5px] text-[#6E6E73] dark:text-[#A1A1A6] m-0">
            This portal is reserved for authorized Dealer Administrators and Staff.
          </p>
          <Button variant="primary" onClick={() => navigate('/')} className="mt-2">
            Return to Workspace
          </Button>
        </div>
      </div>
    );
  }

  return <AppShell />;
};

export default DealerLayout;
