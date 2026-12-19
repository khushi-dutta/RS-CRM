import React from 'react';
import { Form, Input, message, Skeleton } from 'antd';
import { useMutation } from '@tanstack/react-query';
import axios from 'axios';
import { useAuthStore } from '../../store/authStore';
import { useDealer } from '../../context/DealerContext';
import { Building2, Mail, Phone, FileText } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { OfficeLocationForm } from '../../components/OfficeLocationForm';
import { errorText } from '../../lib/documents';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

export const DealerSettings: React.FC = () => {
  const [form] = Form.useForm();
  const { accessToken } = useAuthStore();
  const { settings, loading, refreshSettings } = useDealer();

  usePageHeader({
    breadcrumbs: ['Dealer Portal', 'Company Profile'],
    title: 'My Company',
  });

  React.useEffect(() => {
    if (settings) {
      form.setFieldsValue({
        companyName: settings.companyName,
        contactEmail: settings.contactEmail,
        contactPhone: settings.contactPhone,
        gstNumber: settings.gstNumber,
      });
    }
  }, [settings, form]);

  const updateMutation = useMutation({
    mutationFn: async (values: any) => {
      await axios.put(`${import.meta.env.VITE_API_URL || 'http://localhost:4000/api'}/dealer/settings`, values, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    },
    onSuccess: () => {
      message.success('Company settings updated');
      refreshSettings();
    },
    onError: (err: any) => {
      message.error(errorText(err, 'Failed to update settings'));
    },
  });

  if (loading) return <Skeleton active />;

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          My Company
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Manage your dealership profile, billing contact, and tax registration
        </p>
      </div>

      <Card>
        <Form layout="vertical" form={form} requiredMark={false} onFinish={updateMutation.mutate}>
          <Form.Item label="Company / Entity Name" name="companyName" rules={[{ required: true, message: 'Company name is required' }]}>
            <Input prefix={<Building2 size={15} strokeWidth={1.5} className="text-[#86868B] mr-1" />} />
          </Form.Item>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <Form.Item label="Contact Email" name="contactEmail">
              <Input prefix={<Mail size={15} strokeWidth={1.5} className="text-[#86868B] mr-1" />} />
            </Form.Item>
            <Form.Item label="Contact Phone" name="contactPhone">
              <Input prefix={<Phone size={15} strokeWidth={1.5} className="text-[#86868B] mr-1" />} className="tabular-nums" />
            </Form.Item>
          </div>

          <Form.Item label="GST / Tax Registration Number" name="gstNumber">
            <Input prefix={<FileText size={15} strokeWidth={1.5} className="text-[#86868B] mr-1" />} className="font-mono tabular-nums" />
          </Form.Item>

          <div className="flex justify-end pt-3 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="primary" type="submit" loading={updateMutation.isPending}>
              Save Changes
            </Button>
          </div>
        </Form>
      </Card>

      <Card>
        <OfficeLocationForm
          office={settings?.office}
          saving={updateMutation.isPending}
          onSave={(office) => updateMutation.mutate({ office })}
        />
      </Card>
    </div>
  );
};

export default DealerSettings;
