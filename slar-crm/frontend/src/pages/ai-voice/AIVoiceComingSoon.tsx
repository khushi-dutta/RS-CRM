import React from 'react';
import { Phone } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const AIVoiceComingSoon: React.FC = () => {
  const navigate = useNavigate();

  usePageHeader({
    breadcrumbs: ['Calling', 'AI Voice'],
    title: 'AI Voice Campaigns',
  });

  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <Card className="max-w-md w-full text-center">
        <div className="py-4 flex flex-col items-center">
          <div className="w-12 h-12 rounded-full bg-[#EAF3FF] text-[#0071E3] flex items-center justify-center mb-4">
            <Phone size={22} strokeWidth={1.5} />
          </div>
          <StatusBadge status="SENT" label="In Preview" dot={false} />
          <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7] mt-3 mb-1.5">
            AI Voice Calling
          </h2>
          <p className="text-[13.5px] text-[#6E6E73] mb-5 leading-relaxed">
            Automated outbound voice campaigns are not enabled on this workspace yet. You can continue calling and logging dispositions from Raw Leads.
          </p>
          <Button variant="primary" onClick={() => navigate('/calling-staff/raw-leads')}>
            Open Raw Leads
          </Button>
        </div>
      </Card>
    </div>
  );
};

export default AIVoiceComingSoon;
