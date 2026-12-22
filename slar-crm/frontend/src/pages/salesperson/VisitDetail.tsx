import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api as backendApi } from '../../lib/api';
import { Alert, Card, Button, DatePicker, Form, Input, Modal, Result, Select, InputNumber, Upload, message, Tabs, Typography, Spin, Popconfirm } from 'antd';
import dayjs from 'dayjs';
import type { UploadFile } from 'antd';
import { CalendarOutlined, EnvironmentOutlined, CheckCircleOutlined, CloseCircleOutlined, UploadOutlined, ClearOutlined, SaveOutlined, CarOutlined } from '@ant-design/icons';
import SignatureCanvas from 'react-signature-canvas';
import VisitOutcomeModal from '../../components/VisitOutcomeModal';
import { ACCEPTED_FILES, errorText, fileProblem } from '../../lib/documents';
import { futureOnly, notInThePast } from '../../lib/schedule';
import { LoadError } from '../../components/ui/LoadError';
import { contactOf, fileTravelLogWhenDone } from '../../lib/travel';
import { useAuthStore } from '../../store/authStore';

const { Title, Text } = Typography;
const { Option } = Select;
const { TextArea } = Input;

const VISIT_FILES = [
  { field: 'aadhaar_front', title: 'Aadhaar Front' },
  { field: 'aadhaar_back', title: 'Aadhaar Back' },
  { field: 'electricity_bill', title: 'Electricity Bill' },
  { field: 'site_photos', title: 'Site Photos (up to 10)', max: 10 },
];

export default function VisitDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const sigPad = useRef<any>(null);

  const [currentLoc, setCurrentLoc] = useState<[number, number] | null>(null);
  const [distance, setDistance] = useState<number | null>(null);
  const [locationProblem, setLocationProblem] = useState<string | null>(null);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleForm] = Form.useForm();
  const user = useAuthStore((state) => state.user);
  const [checkInStatus, setCheckInStatus] = useState<any>(null);
  
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [files, setFiles] = useState<Record<string, UploadFile[]>>({});
  const [form] = Form.useForm();
  const showError = (fallback: string) => (err: any) => message.error(errorText(err, fallback));
  
  // Queries
  const { data: visit, isLoading, error, refetch } = useQuery({
    queryKey: ['visit', id],
    queryFn: async () => (await backendApi.get(`/visits/${id}`)).data.data,
    retry: false,
  });

  const surveyFormQuery = useQuery({
    queryKey: ['visit-form', id],
    queryFn: async () => (await backendApi.get(`/visits/${id}/form`)).data.data,
    enabled: !!visit && (visit.status === 'CHECKED_IN' || visit.status === 'COMPLETED')
  });
  const surveyForm = surveyFormQuery.data;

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
    if (visit?.status === 'SCHEDULED' && !navigator.geolocation) setLocationProblem('This device cannot share its location.');
    if (navigator.geolocation && visit && visit.status === 'SCHEDULED') {
      const getDist = () => {
        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            setCurrentLoc([pos.coords.latitude, pos.coords.longitude]);
            setLocationProblem(null);
            try {
              const res = await backendApi.get(`/visits/${id}/checkin-status`, {
                params: { lat: pos.coords.latitude, lng: pos.coords.longitude }
              });
              setCheckInStatus(res.data.data);
              setDistance(res.data.data.distance);
            } catch (err) {
              setLocationProblem(errorText(err, 'The distance could not be measured'));
            }
          },
          (err) => setLocationProblem(
            err.code === err.PERMISSION_DENIED
              ? 'Location is turned off for this site. Allow it in your browser settings to check in.'
              : 'Your location could not be found. Move to an open place or turn on GPS.'
          ),
          { enableHighAccuracy: true, timeout: 15000 }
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

  const refreshVisit = () =>
    ['visit', 'my-route', 'lead', 'customer', 'sales-dashboard-stats'].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));

  const cancelMutation = useMutation({
    mutationFn: async () => backendApi.delete(`/visits/${id}`),
    onSuccess: () => {
      message.success('Visit cancelled');
      refreshVisit();
    },
    onError: showError('The visit was not cancelled. Please try again.')
  });

  const rescheduleMutation = useMutation({
    mutationFn: async (values: any) => backendApi.patch(`/visits/${id}`, { scheduledAt: values.scheduledAt.toISOString() }),
    onSuccess: () => {
      message.success('Visit moved');
      setRescheduleOpen(false);
      refreshVisit();
    },
    onError: showError('The visit was not moved. Please try again.')
  });

  // Only a salesperson claims petrol for their visits, not an admin who ends one for them
  const fileTravelLog = () => {
    if (!user || user.role !== 'SALESPERSON') return;
    fileTravelLogWhenDone(user.id).then(
      (done) => done && message[done.filed ? 'success' : 'info'](done.text),
      () => message.warning('The daily travel log could not be submitted')
    );
  };

  const completeMutation = useMutation({
    mutationFn: async () => backendApi.post(`/visits/${id}/complete`),
    onSuccess: () => {
      message.success('Visit marked as completed!');
      refreshVisit();
      fileTravelLog();
      navigate('/salesperson/route');
    },
    onError: showError('The visit was not completed. Please try again.')
  });

  const isLeadVisit = !!visit?.leadId;
  // Once the deal is closed there is no sales outcome left to record
  const needsOutcome = isLeadVisit && !visit.lead?.customerId;
  const hasPosition = !!visit?.lat && !!visit?.lng;

  const renderCheckInLocker = () => {
    if (visit.status === 'COMPLETED') return <div className="text-center p-6"><CheckCircleOutlined className="text-4xl text-emerald-500 mb-2" /><br/><b>Completed</b></div>;
    if (visit.status === 'CANCELLED') return <Alert type="info" showIcon message="This visit was cancelled" description="Schedule a new visit if you still need to go." />;
    if (visit.status === 'CHECKED_IN') return null;
    
    return (
      <Card className="text-center shadow-sm border-blue-200 bg-blue-50/50 dark:bg-blue-900/20">
        <CarOutlined className="text-4xl text-apple-gray mb-2" />
        <div className="mb-4">
          <div className="text-2xl font-bold">{!hasPosition ? 'No map position' : distance !== null ? `${distance}m` : locationProblem ? 'Distance unknown' : 'Measuring...'}</div>
          <Text type="secondary">{hasPosition ? 'from customer location' : 'This address could not be found on the map, so check-in is not available'}</Text>
        </div>
        {hasPosition && locationProblem && <Alert type="warning" showIcon className="mb-4 text-left" message={locationProblem} />}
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
      return (files[field] || []).flatMap((f) => (f.originFileObj ? [{ field, file: f.originFileObj }] : []));
    });
    const problem = fileProblem(chosen.map((c) => c.file));
    if (problem) return message.error(problem);

    const formData = new FormData();
    // getTrimmedCanvas() crashes in Vite builds, so the whole canvas is sent
    formData.append('signature', sigPad.current.getCanvas().toDataURL('image/png'));
    chosen.forEach(({ field, file }) => formData.append(field, file));
    uploadDocsMutation.mutate(formData);
  };

  if (isLoading) return <div className="p-10 flex justify-center"><Spin size="large" /></div>;
  if (!visit) {
    const missing = (error as any)?.response?.status === 404;
    return (
      <Result
        status={missing ? '404' : 'warning'}
        title={missing ? 'Visit not found' : 'Could not load the visit'}
        subTitle={missing ? 'It does not exist, or it belongs to somebody else.' : errorText(error, 'Please try again.')}
        extra={[
          <Button key="back" onClick={() => navigate('/salesperson/route')}>Back to the Route</Button>,
          ...(missing ? [] : [<Button key="retry" type="primary" onClick={() => refetch()}>Try Again</Button>]),
        ]}
      />
    );
  }

  const isOpen = visit.status === 'SCHEDULED' || visit.status === 'CHECKED_IN';

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-20">
      <div className="flex justify-between items-start gap-3">
        <div className="min-w-0">
          <Title level={4} className="!mb-1">{contactOf(visit).name}</Title>
          <Text type="secondary" className="flex items-center gap-1"><EnvironmentOutlined /> {visit.address}</Text>
          <Text type="secondary" className="flex items-center gap-1"><CalendarOutlined /> {dayjs(visit.scheduledAt).format('ddd, D MMM YYYY, h:mm A')}</Text>
        </div>
        <span className={['shrink-0 px-3 py-1 rounded-full text-xs font-semibold', visit.status === 'COMPLETED' ? 'bg-[#E8F8EE] text-[#157F3D]' : visit.status === 'CHECKED_IN' ? 'bg-[#EAF3FF] text-[#0062C4]' : 'bg-[#F2F2F7] text-[#1D1D1F]'].join(' ')}>
          {visit.status.replace('_', ' ')}
        </span>
      </div>

      {isOpen && (
        <div className="flex flex-wrap gap-2">
          {visit.status === 'SCHEDULED' && (
            <Button
              icon={<CalendarOutlined />}
              onClick={() => {
                rescheduleForm.setFieldsValue({ scheduledAt: dayjs(visit.scheduledAt) });
                setRescheduleOpen(true);
              }}
            >
              Change Time
            </Button>
          )}
          <Popconfirm
            title="Cancel this visit?"
            description={needsOutcome ? 'The lead goes back to Follow Up when it has no other visit.' : undefined}
            okText="Cancel Visit"
            cancelText="Keep It"
            onConfirm={() => cancelMutation.mutate()}
          >
            <Button danger icon={<CloseCircleOutlined />} loading={cancelMutation.isPending}>Cancel Visit</Button>
          </Popconfirm>
        </div>
      )}

      {renderCheckInLocker()}

      {(visit.status === 'CHECKED_IN' || visit.status === 'COMPLETED') && (
        <Card className="shadow-sm">
          <Tabs defaultActiveKey="1" items={[
            {
              key: '1',
              label: 'Site Survey',
              children: (
                <Form layout="vertical" form={form} disabled={!isOpen} onFinish={(v) => saveFormMutation.mutate(v)}>
                  <LoadError className="mb-4" queries={[surveyFormQuery]} message="The saved survey could not be loaded. Saving now would replace it." />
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
                  {isOpen && <Button type="primary" htmlType="submit" loading={saveFormMutation.isPending} icon={<SaveOutlined />}>Save Survey</Button>}
                </Form>
              )
            },
            // Documents belong to a customer, and a lead has none until the deal is closed
            ...(isLeadVisit || !isOpen ? [] : [{
              key: '2',
              label: 'Documents & Sign',
              children: (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {VISIT_FILES.map(({ field, title, max }) => (
                      <Card key={field} size="small" title={title}>
                        <Upload
                          maxCount={max || 1}
                          multiple={!!max}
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
                    <div className="border border-solid border-[rgba(0,0,0,0.12)] rounded-lg mt-2 overflow-hidden bg-white dark:bg-white touch-none">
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
          {needsOutcome ? (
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

      <Modal
        title="Change the time of this visit"
        open={rescheduleOpen}
        onCancel={() => setRescheduleOpen(false)}
        onOk={() => rescheduleForm.submit()}
        okText="Save"
        confirmLoading={rescheduleMutation.isPending}
        forceRender
      >
        <Form form={rescheduleForm} layout="vertical" onFinish={(v) => rescheduleMutation.mutate(v)}>
          <Form.Item name="scheduledAt" label="New date and time" rules={[{ required: true, message: 'Choose a date and time' }, notInThePast]}>
            <DatePicker showTime={{ minuteStep: 15 }} format="DD MMM YYYY, HH:mm" className="w-full" {...futureOnly} />
          </Form.Item>
        </Form>
      </Modal>

      <VisitOutcomeModal
        visit={outcomeOpen ? visit : null}
        onClose={() => setOutcomeOpen(false)}
        onSaved={(outcome) => {
          refreshVisit();
          fileTravelLog();
          navigate(outcome === 'AGREED' ? `/salesperson/leads/${visit.leadId}?closeDeal=1` : '/salesperson/route');
        }}
      />
    </div>
  );
}
