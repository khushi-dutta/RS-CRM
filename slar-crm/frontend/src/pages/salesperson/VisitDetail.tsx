import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api as backendApi } from '../../lib/api';
import { Card, Button, Form, Input, Select, InputNumber, Upload, message, Tabs, Typography, Spin, Popconfirm } from 'antd';
import type { UploadFile } from 'antd';
import { EnvironmentOutlined, CheckCircleOutlined, UploadOutlined, ClearOutlined, SaveOutlined, CarOutlined } from '@ant-design/icons';
import SignatureCanvas from 'react-signature-canvas';
import VisitOutcomeModal from '../../components/VisitOutcomeModal';
import { ACCEPTED_FILES, fileProblem } from '../../lib/documents';

const { Title, Text } = Typography;
const { Option } = Select;
const { TextArea } = Input;

const VISIT_FILES = [
  { field: 'aadhaar_front', title: 'Aadhaar Front' },
  { field: 'electricity_bill', title: 'Electricity Bill' },
];

export default function VisitDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const sigPad = useRef<any>(null);

  const [currentLoc, setCurrentLoc] = useState<[number, number] | null>(null);
  const [distance, setDistance] = useState<number | null>(null);
  const [checkInStatus, setCheckInStatus] = useState<any>(null);
  
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [files, setFiles] = useState<Record<string, UploadFile[]>>({});
  const [form] = Form.useForm();
  const showError = (fallback: string) => (err: any) => message.error(err.response?.data?.error?.message || fallback);
  
  // Queries
  const { data: visit, isLoading } = useQuery({
    queryKey: ['visit', id],
    queryFn: async () => (await backendApi.get(`/visits/${id}`)).data.data
  });

  const { data: surveyForm } = useQuery({
    queryKey: ['visit-form', id],
    queryFn: async () => (await backendApi.get(`/visits/${id}/form`)).data.data,
    enabled: !!visit && (visit.status === 'CHECKED_IN' || visit.status === 'COMPLETED')
  });

  useEffect(() => {
    if (surveyForm) {
      form.setFieldsValue({
        systemSizeKw: surveyForm.roofDimensions?.size,
        roofType: surveyForm.roofType,
        panelCount: surveyForm.panelCount,
        inverterBrand: surveyForm.inverterModel,
        notes: surveyForm.specialNotes
      });
    }
  }, [surveyForm, form]);

  useEffect(() => {
    if (navigator.geolocation && visit && visit.status === 'SCHEDULED') {
      const getDist = () => {
        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            setCurrentLoc([pos.coords.latitude, pos.coords.longitude]);
            try {
              const res = await backendApi.get(`/visits/${id}/checkin-status`, {
                params: { lat: pos.coords.latitude, lng: pos.coords.longitude }
              });
              setCheckInStatus(res.data.data);
              setDistance(res.data.data.distance);
            } catch(e) {}
          },
          () => {}, { enableHighAccuracy: true }
        );
      };
      getDist();
      const interval = setInterval(getDist, 10000);
      return () => clearInterval(interval);
    }
  }, [visit, id]);

  const checkInMutation = useMutation({
    mutationFn: async () => {
      if (!currentLoc) throw new Error('Location unavailable');
      const res = await backendApi.post(`/visits/${id}/checkin`, { lat: currentLoc[0], lng: currentLoc[1] });
      return res.data;
    },
    onSuccess: (res) => {
      if (res.data.canCheckIn === false) {
        message.warning(`Too far to check in. You are ${res.data.distance}m away (max 200m).`);
      } else {
        message.success('Checked in successfully!');
        queryClient.invalidateQueries({ queryKey: ['visit', id] });
      }
    },
    onError: showError('Check-in failed. Please verify your location settings.')
  });

  const saveFormMutation = useMutation({
    mutationFn: async (values: any) => backendApi.put(`/visits/${id}/form`, values),
    onSuccess: () => message.success('Survey saved.'),
    onError: showError('The survey was not saved. Please try again.')
  });

  const uploadDocsMutation = useMutation({
    mutationFn: async (formData: FormData) => backendApi.post(`/visits/${id}/documents`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }),
    onSuccess: () => {
      message.success('Documents & Signature uploaded successfully.');
      setFiles({});
      sigPad.current?.clear();
    },
    onError: showError('The documents were not uploaded. Please try again.')
  });

  const completeMutation = useMutation({
    mutationFn: async () => backendApi.post(`/visits/${id}/complete`),
    onSuccess: () => {
      message.success('Visit marked as completed!');
      navigate('/salesperson/route');
    },
    onError: showError('The visit was not completed. Please try again.')
  });

  const isLeadVisit = !!visit?.leadId;
  const hasPosition = !!visit?.lat && !!visit?.lng;

  const renderCheckInLocker = () => {
    if (visit.status === 'COMPLETED') return <div className="text-center p-6"><CheckCircleOutlined className="text-4xl text-emerald-500 mb-2" /><br/><b>Completed</b></div>;
    if (visit.status === 'CHECKED_IN') return null;
    
    return (
      <Card className="text-center shadow-sm border-blue-200 bg-blue-50/50">
        <CarOutlined className="text-4xl text-apple-gray mb-2" />
        <div className="mb-4">
          <div className="text-2xl font-bold">{!hasPosition ? 'No map position' : distance !== null ? `${distance}m` : 'Measuring...'}</div>
          <Text type="secondary">{hasPosition ? 'from customer location' : 'This address could not be found on the map, so check-in is not available'}</Text>
        </div>
        <Button 
          type="primary" 
          size="large" 
          className="w-full md:w-auto"
          disabled={!checkInStatus?.canCheckIn}
          loading={checkInMutation.isPending}
          onClick={() => checkInMutation.mutate()}
        >
          Check In Now
        </Button>
      </Card>
    );
  };

  const clearSig = () => sigPad.current?.clear();
  const submitDocForm = async () => {
    if (sigPad.current?.isEmpty()) return message.error('Signature is required to complete documentation.');
    
    const chosen = VISIT_FILES.flatMap(({ field }) => {
      const file = files[field]?.[0]?.originFileObj;
      return file ? [{ field, file }] : [];
    });
    const problem = fileProblem(chosen.map((c) => c.file));
    if (problem) return message.error(problem);

    const formData = new FormData();
    // getTrimmedCanvas() crashes in Vite builds, so the whole canvas is sent
    formData.append('signature', sigPad.current.getCanvas().toDataURL('image/png'));
    chosen.forEach(({ field, file }) => formData.append(field, file));
    uploadDocsMutation.mutate(formData);
  };

  if (isLoading || !visit) return <div className="p-10 flex justify-center"><Spin size="large" /></div>;

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-20">
      <div className="flex justify-between items-start">
        <div>
          <Title level={4} className="!mb-1">{visit.customer?.name || visit.lead?.name}</Title>
          <Text type="secondary" className="flex items-center gap-1"><EnvironmentOutlined /> {visit.address}</Text>
        </div>
        <span className={['px-3 py-1 rounded-full text-xs font-semibold', visit.status === 'COMPLETED' ? 'bg-green-100 text-green-700' : visit.status === 'CHECKED_IN' ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-apple-textLight dark:text-apple-textDark'].join(' ')}>
          {visit.status.replace('_', ' ')}
        </span>
      </div>

      {renderCheckInLocker()}

      {(visit.status === 'CHECKED_IN' || visit.status === 'COMPLETED') && (
        <Card className="shadow-sm">
          <Tabs defaultActiveKey="1" items={[
            {
              key: '1',
              label: 'Site Survey',
              children: (
                <Form layout="vertical" form={form} onFinish={(v) => saveFormMutation.mutate(v)}>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                    <Form.Item label="System Size (kW)" name="systemSizeKw"><InputNumber className="w-full" /></Form.Item>
                    <Form.Item label="Roof Type" name="roofType">
                      <Select>
                        <Option value="RCC">RCC (Concrete)</Option>
                        <Option value="TinShed">Tin Shed</Option>
                        <Option value="Tiles">Tiles</Option>
                      </Select>
                    </Form.Item>
                    <Form.Item label="Panel Brand/Tech" name="panelBrand"><Input /></Form.Item>
                    <Form.Item label="Inverter Brand" name="inverterBrand"><Input /></Form.Item>
                    <Form.Item label="Est. Panel Count" name="panelCount"><InputNumber className="w-full" /></Form.Item>
                    <Form.Item className="md:col-span-2" label="Survey Notes" name="notes"><TextArea rows={3} /></Form.Item>
                  </div>
                  <Button type="primary" htmlType="submit" loading={saveFormMutation.isPending} icon={<SaveOutlined />}>Save Survey</Button>
                </Form>
              )
            },
            // Documents belong to a customer, and a lead has none until the deal is closed
            ...(isLeadVisit ? [] : [{
              key: '2',
              label: 'Documents & Sign',
              children: (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {VISIT_FILES.map(({ field, title }) => (
                      <Card key={field} size="small" title={title}>
                        <Upload
                          maxCount={1}
                          accept={ACCEPTED_FILES}
                          beforeUpload={() => false}
                          fileList={files[field] || []}
                          onChange={({ fileList }) => setFiles((prev) => ({ ...prev, [field]: fileList }))}
                          listType="picture"
                          capture="environment"
                        >
                          <Button icon={<UploadOutlined />}>Camera/Upload</Button>
                        </Upload>
                      </Card>
                    ))}
                  </div>
                  
                  <div>
                    <Text strong>Customer Signature</Text>
                    <div className="border border-transparent rounded-lg mt-2 overflow-hidden bg-transparent touch-none">
                      <SignatureCanvas 
                        ref={sigPad}
                        penColor="black"
                        canvasProps={{className: 'w-full h-48'}} 
                      />
                    </div>
                    <div className="flex gap-2 mt-2">
                      <Button onClick={clearSig} icon={<ClearOutlined />}>Clear</Button>
                    </div>
                  </div>
                  
                  <Button type="primary" onClick={submitDocForm} loading={uploadDocsMutation.isPending} className="w-full">
                    Upload Documents & Signature
                  </Button>
                </div>
              )
            }])
          ]} />
        </Card>
      )}

      {(visit.status === 'CHECKED_IN' || (visit.status === 'SCHEDULED' && !hasPosition)) && (
        <div className="fixed bottom-0 left-0 right-0 p-4 bg-apple-cardLight dark:bg-apple-cardDark border-t lg:static lg:bg-transparent lg:p-0 lg:border-0 lg:mt-6 z-50">
          {isLeadVisit ? (
            <Button type="primary" size="large" className="w-full h-12 bg-emerald-600 hover:bg-emerald-500" icon={<CheckCircleOutlined />} onClick={() => setOutcomeOpen(true)}>
              Record Outcome & Finish Visit
            </Button>
          ) : (
            <Popconfirm title="Complete this visit? You cannot edit basic details after completion." onConfirm={() => completeMutation.mutate()}>
              <Button type="primary" size="large" className="w-full h-12 bg-emerald-600 hover:bg-emerald-500" icon={<CheckCircleOutlined />}>
                Complete Visit & Return
              </Button>
            </Popconfirm>
          )}
        </div>
      )}

      <VisitOutcomeModal
        visit={outcomeOpen ? visit : null}
        onClose={() => setOutcomeOpen(false)}
        onSaved={(outcome) => {
          ['visit', 'my-route', 'lead'].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
          navigate(outcome === 'AGREED' ? `/salesperson/leads/${visit.leadId}?closeDeal=1` : '/salesperson/route');
        }}
      />
    </div>
  );
}
