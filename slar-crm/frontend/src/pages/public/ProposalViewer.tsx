import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, Row, Col, Statistic, Tag, Divider, Spin, Alert, Button, Modal, Typography, message } from 'antd';
import { 
  Sun, Zap, IndianRupee, TrendingUp, Leaf, Calendar,
  Award, CheckCircle2, Download, Shield, Phone, Mail
} from 'lucide-react';
import ProposalChatbot from '../../components/proposal/ProposalChatbot';
import { api } from '../../lib/api';
import { errorText, saveFile } from '../../lib/documents';

const formatDay = (date: string) =>
  new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
const rupees = (amount?: number | null) => `₹${Math.round(amount || 0).toLocaleString('en-IN')}`;

/** One line of the proposal. Nothing is shown for a value the proposal does not have. */
const Spec = ({ label, value }: { label: string; value?: React.ReactNode }) =>
  value ? (
    <div className="flex justify-between gap-4 border-b pb-2">
      <Text strong>{label}</Text>
      <Text className="text-right">{value}</Text>
    </div>
  ) : null;

const { Title, Text, Paragraph } = Typography;

export default function ProposalViewer() {
  const { token } = useParams<{ token: string }>();
  const queryClient = useQueryClient();
  const [downloading, setDownloading] = useState(false);

  const { data: proposal, isLoading, error } = useQuery({
    queryKey: ['public-proposal', token],
    queryFn: () => api.get(`/proposals/public/${token}`).then(r => r.data.data),
    retry: false,
  });

  const accept = useMutation({
    mutationFn: () => api.post(`/proposals/public/${token}/accept`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['public-proposal', token] }),
    onError: (err) => {
      message.error(errorText(err, 'Your answer was not saved. Please try again.'));
      queryClient.invalidateQueries({ queryKey: ['public-proposal', token] });
    },
  });

  const downloadPdf = async () => {
    setDownloading(true);
    try {
      const res = await api.get(`/proposals/public/${token}/pdf`, { responseType: 'blob' });
      saveFile(res.data, `Solar-proposal-v${proposal.versionNumber}.pdf`);
    } catch {
      message.error('The PDF could not be downloaded. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Spin size="large" />
      </div>
    );
  }

  // Only the server can say that a link is not valid
  if (error && (error as any).response?.status !== 404) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
        <Alert
          message="Could not load the proposal"
          description={errorText(error, 'Please try again in a moment.')}
          type="warning"
          showIcon
          action={<Button onClick={() => queryClient.invalidateQueries({ queryKey: ['public-proposal', token] })}>Try Again</Button>}
        />
      </div>
    );
  }

  if (error || !proposal) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
        <Alert
          message="Proposal Not Found"
          description="This proposal link is invalid or has expired. Please contact your salesperson for a new link."
          type="error"
          showIcon
        />
      </div>
    );
  }

  const customer = proposal.customer || proposal.lead;
  const salesperson = proposal.creator;
  const company = proposal.company || {};
  const superseded = proposal.status === 'SUPERSEDED';
  const expired = new Date(proposal.validUntil) < new Date();

  const askAccept = () =>
    Modal.confirm({
      title: 'Accept this proposal?',
      content: `${proposal.systemSizeKw} kW for ${rupees(proposal.netCost)} after subsidy. ${salesperson.name} will contact you about the next steps. Nothing is paid now.`,
      okText: 'Yes, I Accept',
      cancelText: 'Not Yet',
      onOk: () => accept.mutateAsync().catch(() => undefined),
    });

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      {/* Header */}
      <div className="bg-[#1D1D1F] text-white py-10">
        <div className="max-w-6xl mx-auto px-6">
          <div className="flex items-center gap-3 mb-4">
            {company.logoDataUrl ? (
              <img src={company.logoDataUrl} alt="" className="h-14 max-w-[140px] object-contain bg-white rounded-lg p-1.5" />
            ) : (
              <Sun size={40} />
            )}
            <div>
              {company.name && <div className="text-base font-semibold text-white">{company.name}</div>}
              {proposal.tagline && <div className="text-sm text-blue-100">{proposal.tagline}</div>}
              <Title level={2} className="!text-white !mb-0">
                Solar Installation Proposal
              </Title>
              <Text className="text-blue-100">
                Prepared for {customer.name}
              </Text>
            </div>
          </div>
          
          <div className="flex flex-wrap gap-4 mt-6">
            <Tag color="gold" className="text-base px-4 py-1">
              <Zap size={16} className="inline mr-1" />
              {proposal.systemSizeKw} kW System
            </Tag>
            <Tag color="green" className="text-base px-4 py-1">
              <Leaf size={16} className="inline mr-1" />
              {proposal.panelCount} Solar Panels
            </Tag>
            <Tag color="blue" className="text-base px-4 py-1">
              <Calendar size={16} className="inline mr-1" />
              {formatDay(proposal.sentAt || proposal.createdAt)}
            </Tag>
          </div>

          <div className="flex flex-wrap gap-3 mt-6">
            {proposal.canAccept && (
              <Button type="primary" size="large" icon={<CheckCircle2 size={18} />} loading={accept.isPending} onClick={askAccept}>
                Accept Proposal
              </Button>
            )}
            <Button size="large" icon={<Download size={18} />} loading={downloading} onClick={downloadPdf}>
              Download PDF
            </Button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
        {superseded && (
          <Alert
            type="warning"
            showIcon
            message="This proposal was replaced by a newer version"
            description={proposal.newerToken ? 'The price and the system below are no longer valid.' : `The price and the system below are no longer valid. Please ask ${salesperson.name} for the new one.`}
            action={
              proposal.newerToken ? (
                <Button type="primary" href={`/proposal/view/${proposal.newerToken}`}>Open the New Version</Button>
              ) : undefined
            }
          />
        )}
        {proposal.status === 'ACCEPTED' && (
          <Alert
            type="success"
            showIcon
            message="This proposal is accepted"
            description={`Thank you. ${salesperson.name} will contact you about the next steps.`}
          />
        )}
        {proposal.status === 'SENT' && expired && (
          <Alert
            type="warning"
            showIcon
            message={`The price in this proposal was valid until ${formatDay(proposal.validUntil)}`}
            description={`Please ask ${salesperson.name} for a new one.`}
          />
        )}

        {/* Key Metrics */}
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} md={6}>
            <Card className="text-center shadow-md hover:shadow-lg transition">
              <Statistic
                title="System Size"
                value={proposal.systemSizeKw}
                suffix="kW"
                valueStyle={{ color: '#1890ff' }}
                prefix={<Zap size={24} />}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card className="text-center shadow-md hover:shadow-lg transition">
              <Statistic
                title="Net Cost"
                value={proposal.netCost}
                prefix="₹"
                valueStyle={{ color: '#52c41a' }}
                formatter={(value) => `${Number(value).toLocaleString('en-IN')}`}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card className="text-center shadow-md hover:shadow-lg transition">
              <Statistic
                title="Total Cost"
                value={proposal.totalCost}
                prefix="₹"
                valueStyle={{ color: '#faad14' }}
                formatter={(value) => `${Number(value).toLocaleString('en-IN')}`}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card className="text-center shadow-md hover:shadow-lg transition">
              <Statistic
                title="Yearly Generation"
                value={proposal.annualGeneration || 'On request'}
                suffix={proposal.annualGeneration ? 'kWh' : undefined}
                prefix={<TrendingUp size={24} />}
                valueStyle={{ color: '#eb2f96' }}
              />
            </Card>
          </Col>
        </Row>

        {/* System Specifications */}
        <Card title={<><Sun className="inline mr-2" />System Specifications</>} className="shadow-md">
          <Row gutter={[24, 16]}>
            <Col xs={24} md={12}>
              <div className="space-y-3">
                <Spec label="Solar Panels" value={[proposal.panelBrand, proposal.panelModel].filter(Boolean).join(' ')} />
                <Spec label="Panel Count" value={`${proposal.panelCount} panels × ${proposal.panelWattage}W`} />
                <Spec label="Inverter" value={[proposal.inverterBrand, proposal.inverterModel].filter(Boolean).join(' ')} />
                <Spec label="Inverter Capacity" value={proposal.inverterCapacity ? `${proposal.inverterCapacity} kW` : null} />
              </div>
            </Col>
            <Col xs={24} md={12}>
              <div className="space-y-3">
                <Spec label="Structure Type" value={proposal.structureType} />
                <Spec label="Roof Type" value={proposal.roofType} />
                <Spec label="DCR Compliant" value={proposal.isDCR ? 'Yes' : 'No'} />
                <Spec label="Annual Generation" value={proposal.annualGeneration ? `${proposal.annualGeneration.toLocaleString('en-IN')} kWh/year` : null} />
              </div>
            </Col>
          </Row>
        </Card>

        {/* Financial Breakdown */}
        <Card title={<><IndianRupee className="inline mr-2" />Financial Details</>} className="shadow-md">
          <div className="space-y-4">
            <div className="flex justify-between text-lg">
              <Text>Total System Cost</Text>
              <Text strong>{rupees(proposal.totalCost)}</Text>
            </div>
            <div className="flex justify-between text-lg text-green-600">
              <Text className="text-green-600">Subsidy Amount</Text>
              <Text strong>{proposal.subsidyAmount ? `- ${rupees(proposal.subsidyAmount)}` : '₹0'}</Text>
            </div>
            <Divider className="!my-2" />
            <div className="flex justify-between text-xl">
              <Text strong>Net Cost (After Subsidy)</Text>
              <Text strong className="text-blue-600">
                {rupees(proposal.netCost)}
              </Text>
            </div>

            {proposal.loanApplicable && (proposal.loanAmount || proposal.emi || proposal.loanTenure) && (
              <>
                <Divider />
                <div className="bg-blue-50 rounded-lg p-4 space-y-2">
                  <Text strong className="text-blue-800">Loan Details</Text>
                  <Spec label="Loan Amount" value={proposal.loanAmount ? rupees(proposal.loanAmount) : null} />
                  <Spec label="Monthly EMI" value={proposal.emi ? rupees(proposal.emi) : null} />
                  <Spec
                    label="Loan Tenure"
                    value={proposal.loanTenure ? (proposal.loanTenure % 12 ? `${proposal.loanTenure} months` : `${proposal.loanTenure / 12} year${proposal.loanTenure === 12 ? '' : 's'}`) : null}
                  />
                </div>
              </>
            )}
          </div>
        </Card>

        {/* Environmental Impact */}
        {proposal.co2Savings > 0 && <Card title={<><Leaf className="inline mr-2" />Environmental Impact</>} className="shadow-md bg-green-50">
          <Row gutter={[24, 16]}>
            <Col xs={24} md={12}>
              <div className="text-center p-4">
                <div className="text-4xl font-bold text-green-600">
                  {proposal.co2Savings}
                </div>
                <Text className="text-gray-600">Tonnes of CO₂ Saved</Text>
                <Paragraph className="text-sm text-gray-500 mt-2">
                  Over 25 years of operation
                </Paragraph>
              </div>
            </Col>
            <Col xs={24} md={12}>
              <div className="text-center p-4">
                <div className="text-4xl font-bold text-green-600">
                  {Math.round(proposal.co2Savings * 1000 / 22)}
                </div>
                <Text className="text-gray-600">Trees Equivalent</Text>
                <Paragraph className="text-sm text-gray-500 mt-2">
                  Same impact as planting this many trees
                </Paragraph>
              </div>
            </Col>
          </Row>
        </Card>}

        {/* Warranty Information */}
        {proposal.warranty?.length > 0 && (
          <Card title={<><Shield className="inline mr-2" />Warranty & Support</>} className="shadow-md">
            <Row gutter={[24, 16]}>
              {proposal.warranty.map((line: string) => (
                <Col key={line} xs={24} md={proposal.warranty.length > 2 ? 8 : 12}>
                  <div className="text-center p-4 bg-blue-50 rounded-lg h-full">
                    <Award size={32} className="mx-auto text-blue-600 mb-2" />
                    <Text className="text-sm">{line}</Text>
                  </div>
                </Col>
              ))}
            </Row>
          </Card>
        )}

        {proposal.terms && (
          <Card title="Terms & Conditions" className="shadow-md">
            <Paragraph className="whitespace-pre-line !mb-0">{proposal.terms}</Paragraph>
          </Card>
        )}

        {/* Contact Information */}
        <Card title="Your Solar Consultant" className="shadow-md">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center text-2xl font-bold text-blue-600">
              {salesperson.name.charAt(0)}
            </div>
            <div className="flex-1">
              <Text strong className="text-lg block">{salesperson.name}</Text>
              <div className="flex flex-wrap gap-4 mt-2">
                {salesperson.phone && (
                  <Button type="link" icon={<Phone size={16} />} href={`tel:${salesperson.phone}`} className="!p-0">
                    {salesperson.phone}
                  </Button>
                )}
                {salesperson.email && (
                  <Button type="link" icon={<Mail size={16} />} href={`mailto:${salesperson.email}`} className="!p-0">
                    {salesperson.email}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </Card>

        {/* Footer */}
        <div className="text-center text-gray-500 text-sm py-6">
          {!superseded && proposal.status !== 'ACCEPTED' && (
            <Text type="secondary" className="block">
              {expired ? 'This proposal was valid until' : 'This proposal is valid until'} {formatDay(proposal.validUntil)}.
            </Text>
          )}
          {proposal.footerText && <Text type="secondary" className="block mt-1">{proposal.footerText}</Text>}
          {company.name && (
            <Text type="secondary" className="block mt-1">
              {[company.name, company.phone, company.email].filter(Boolean).join(' · ')}
            </Text>
          )}
        </div>
      </div>

      {/* AI Chatbot Widget */}
      <ProposalChatbot
        proposalId={proposal.id}
        token={token!}
        salespersonName={salesperson.name}
        salespersonPhone={salesperson.phone}
      />
    </div>
  );
}
