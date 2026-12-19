import React, { useEffect, useState } from 'react';
import { Form, InputNumber, message } from 'antd';
import { LocateFixed, Save } from 'lucide-react';
import { Button } from './ui/Button';

export interface OfficeLocation {
  lat: number;
  lng: number;
}

interface OfficeLocationFormProps {
  office?: OfficeLocation | null;
  saving: boolean;
  disabled?: boolean;
  onSave: (office: OfficeLocation) => void;
}

/** Where the office is. Attendance is accepted within 200 m of it. */
export const OfficeLocationForm: React.FC<OfficeLocationFormProps> = ({ office, saving, disabled, onSave }) => {
  const [form] = Form.useForm<OfficeLocation>();
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (office) form.setFieldsValue(office);
  }, [office, form]);

  const useMyPosition = () => {
    if (!navigator.geolocation) {
      message.error('This browser cannot read your location. Type the coordinates instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        form.setFieldsValue({ lat: Number(coords.latitude.toFixed(6)), lng: Number(coords.longitude.toFixed(6)) });
        message.info('Location filled in. Press Save to keep it.');
      },
      () => {
        setLocating(false);
        message.error('Please allow location access, or type the coordinates.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  return (
    <Form form={form} layout="vertical" requiredMark={false} disabled={disabled} onFinish={onSave}>
      <div className="text-[13px] font-medium">Office location for attendance</div>
      <p className="text-[12px] text-[#6E6E73] mt-0.5 mb-3">
        {office
          ? 'Staff can mark attendance within 200 m of this point, or at the place of a visit.'
          : 'Not set yet. Until it is saved, staff can mark attendance only at the place of a visit.'}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
        <Form.Item name="lat" label="Latitude" rules={[{ required: true, message: 'Enter the latitude' }]}>
          <InputNumber className="!w-full" min={-90} max={90} step={0.0001} placeholder="e.g. 18.5204" />
        </Form.Item>
        <Form.Item name="lng" label="Longitude" rules={[{ required: true, message: 'Enter the longitude' }]}>
          <InputNumber className="!w-full" min={-180} max={180} step={0.0001} placeholder="e.g. 73.8567" />
        </Form.Item>
      </div>
      {!disabled && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" icon={<LocateFixed size={14} />} loading={locating} onClick={useMyPosition}>
            Use My Current Location
          </Button>
          <Button variant="primary" type="submit" icon={<Save size={14} />} loading={saving}>
            Save Office Location
          </Button>
        </div>
      )}
    </Form>
  );
};
