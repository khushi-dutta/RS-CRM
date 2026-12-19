import React from 'react';
import { Form, Input, message, Skeleton } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useDealer } from '../../context/DealerContext';
import { Building2, Mail, MapPin, Phone, User } from 'lucide-react';
import { LoadError } from '../../components/ui/LoadError';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { OfficeLocationForm } from '../../components/OfficeLocationForm';
import { errorText } from '../../lib/documents';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

export const DealerSettings: React.FC = () => {
  const [form] = Form.useForm();
  const { settings, loading, refreshSettings } = useDealer();

  usePageHeader({
    breadcrumbs: ['Dealer Portal', 'Company Profile'],
    title: 'My Company',
  });

  React.useEffect(() => {
    if (settings) {
      form.setFieldsValue({
        companyName: settings.companyName,
        contactName: settings.contactName,
        email: settings.email,
        phone: settings.phone,
        address: settings.address,
      });
    }
  }, [settings, form]);

  const updateMutation = useMutation({
    mutationFn: async (values: any) => {
      await api.put('/dealer/settings', values);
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
  // An empty form would look as if nothing had been saved, and saving it would overwrite what is there
  if (!settings) {
    return (
      <LoadError
        queries={[{ isError: true, error: null, isFetching: false, refetch: refreshSettings }]}
        message="Your company details could not be loaded"
      />
    );
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          My Company
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Your dealership's name, contact details and office location
        </p>
      </div>

      <Card>
        <Form layout="vertical" form={form} requiredMark={false} onFinish={(values) => updateMutation.mutate(values)}>
          <Form.Item label="Company / Entity Name" name="companyName" rules={[{ required: true, message: 'Company name is required' }]}>
            <Input prefix={<Building2 size={15} strokeWidth={1.5} className="text-[#86868B] mr-1" />} />
          </Form.Item>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <Form.Item label="Contact Email" name="email" rules={[{ required: true, type: 'email', message: 'Enter a valid email address' }]}>
              <Input prefix={<Mail size={15} strokeWidth={1.5} className="text-[#86868B] mr-1" />} />
            </Form.Item>
            <Form.Item
              label="Contact Phone"
              name="phone"
              rules={[
                { required: true, message: 'Phone is required' },
                { pattern: /^\+?[\d\s-]{10,16}$/, message: 'Enter a valid phone number' },
              ]}
            >
              <Input prefix={<Phone size={15} strokeWidth={1.5} className="text-[#86868B] mr-1" />} className="tabular-nums" />
            </Form.Item>
          </div>

          <Form.Item label="Contact Person" name="contactName" rules={[{ required: true, whitespace: true, message: 'Contact person is required' }]}>
            <Input prefix={<User size={15} strokeWidth={1.5} className="text-[#86868B] mr-1" />} />
          </Form.Item>
          <Form.Item label="Office Address" name="address" rules={[{ required: true, whitespace: true, message: 'Address is required' }]}>
            <Input prefix={<MapPin size={15} strokeWidth={1.5} className="text-[#86868B] mr-1" />} />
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
