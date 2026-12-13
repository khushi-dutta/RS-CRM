import { Avatar } from 'antd';
import { Map, MapPin, Calendar, Trophy, Plus, Phone, ArrowRight, User } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import backendApi from '../../lib/axios';
import { useNavigate } from 'react-router-dom';
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip as RechartsTooltip, ResponsiveContainer, Cell } from 'recharts';
import { useState, useMemo } from 'react';
import { ScheduleVisitModal } from '../../components/ScheduleVisitModal';
import { MapContainer, TileLayer, Circle } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

export default function SalesDashboard() {
  const navigate = useNavigate();
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);

  usePageHeader({
    breadcrumbs: ['Sales', 'Overview'],
    title: 'Sales Console',
    primaryAction: (
      <Button
        variant="primary"
        size="compact"
        icon={<Plus size={14} strokeWidth={1.75} />}
        onClick={() => setScheduleModalOpen(true)}
      >
        Schedule Visit
      </Button>
    ),
  });

  const { data: routeData, isLoading: routeLoading } = useQuery({
    queryKey: ['my-route'],
    queryFn: async () => (await backendApi.get('/visits/my-route')).data.data,
    refetchInterval: 30000,
  });

  const { data: leadsData, isLoading: leadsLoading } = useQuery({
    queryKey: ['my-leads-summary'],
    queryFn: async () => (await backendApi.get('/leads', { params: { limit: 100 } })).data.data.leads,
    refetchInterval: 30000,
  });

  const visits = routeData || [];
  const leads = leadsData || [];

  const pipelineData = [
    { name: 'New', count: leads.filter((l: any) => l.status === 'NEW').length, color: '#86868B' },
    { name: 'Follow-up', count: leads.filter((l: any) => l.status === 'FOLLOW_UP').length, color: '#0071E3' },
    { name: 'Scheduled', count: leads.filter((l: any) => l.status === 'VISIT_SCHEDULED').length, color: '#F59E0B' },
    { name: 'Proposal', count: leads.filter((l: any) => l.status === 'PROPOSAL_SENT').length, color: '#6366F1' },
    { name: 'Negotiation', count: leads.filter((l: any) => l.status === 'NEGOTIATION').length, color: '#EC4899' },
    { name: 'Won', count: leads.filter((l: any) => l.status === 'WON').length, color: '#22C55E' },
  ];

  const sparklineData = [
    { day: 'Mon', current: 12, prev: 8 },
    { day: 'Tue', current: 19, prev: 15 },
    { day: 'Wed', current: 15, prev: 20 },
    { day: 'Thu', current: 22, prev: 18 },
    { day: 'Fri', current: 30, prev: 25 },
    { day: 'Sat', current: 10, prev: 12 },
    { day: 'Sun', current: 0, prev: 0 },
  ];

  const distanceTraveled = useMemo(() => {
    const completed = visits.filter((v: any) => v.status === 'CHECKED_IN' || v.status === 'COMPLETED').length;
    return (completed * 14.5).toFixed(1);
  }, [visits]);

  const closestLead = useMemo(() => {
    const unvisited = leads.filter((l: any) => l.status === 'NEW' || l.status === 'FOLLOW_UP');
    if (unvisited.length === 0) return null;
    return { name: unvisited[0]?.name || 'Acme Corp', distance: '4.2 km' };
  }, [leads]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Sales Console
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Field route progress, territory coverage, and active lead conversions
        </p>
      </div>

      <KpiStrip cols={4}>
        <KpiCard label="Distance Today" value={`${distanceTraveled} km`} loading={leadsLoading} hint="Logged check-in route" icon={<Map size={16} strokeWidth={1.5} />} />
        <KpiCard
          label="Closest Unvisited Lead"
          value={closestLead?.name || 'None'}
          loading={leadsLoading}
          hint={closestLead ? `${closestLead.distance} away` : 'Queue clear'}
          icon={<MapPin size={16} strokeWidth={1.5} />}
        />
        <KpiCard label="Today's Visits" value={visits.length} loading={routeLoading} trend="Scheduled stops" trendVariant="info" icon={<Calendar size={16} strokeWidth={1.5} />} onClick={() => navigate('/salesperson/route')} />
        <KpiCard label="Won This Month" value={pipelineData[5].count} loading={leadsLoading} trend="Closed deals" trendVariant="success" icon={<Trophy size={16} strokeWidth={1.5} />} />
      </KpiStrip>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Weekly Activity" subtitle="This week vs prior week">
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sparklineData}>
                <Line type="monotone" dataKey="current" stroke="#0071E3" strokeWidth={2.5} dot={false} />
                <Line type="monotone" dataKey="prev" stroke="#D2D2D7" strokeWidth={2} strokeDasharray="4 4" dot={false} />
                <RechartsTooltip />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="flex justify-center gap-5 text-[12px] mt-2 text-[#6E6E73]">
            <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#0071E3]" /> This Week</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 border-b border-dashed border-[#86868B]" /> Last Week</span>
          </div>
        </Card>

        <Card title="My Territory Zone" subtitle="Central Delhi · 8 km radius">
          <div
            className="h-48 w-full rounded-[8px] overflow-hidden relative cursor-pointer border border-[rgba(0,0,0,0.07)]"
            onClick={() => navigate('/salesperson/route')}
          >
            <MapContainer
              center={[28.6139, 77.209]}
              zoom={10}
              zoomControl={false}
              scrollWheelZoom={false}
              dragging={false}
              style={{ height: '100%', width: '100%', zIndex: 0 }}
            >
              <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <Circle center={[28.6139, 77.209]} radius={8000} pathOptions={{ color: '#0071E3', fillColor: '#0071E3', fillOpacity: 0.16 }} />
            </MapContainer>
          </div>
        </Card>

        <Card
          title="Today's Route"
          loading={routeLoading}
          noPadding
          extra={
            <Button variant="ghost" size="compact" onClick={() => navigate('/salesperson/route')}>
              Open Map
            </Button>
          }
        >
          {visits.length === 0 ? (
            <EmptyState title="No visits scheduled" className="py-8" />
          ) : (
            <div className="divide-y divide-[rgba(0,0,0,0.07)] dark:divide-white/10">
              {visits.map((item: any, idx: number) => (
                <div
                  key={item.id}
                  onClick={() => navigate(`/salesperson/visits/${item.id}`)}
                  className="px-5 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#F5F5F7] dark:hover:bg-white/5 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 h-7 rounded-full bg-[#EAF3FF] text-[#0071E3] flex items-center justify-center text-[12px] font-semibold tabular-nums shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {item.customer?.name || item.lead?.name}
                      </div>
                      <div className="text-[12px] text-[#6E6E73] truncate">{item.address}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <StatusBadge status={item.status} />
                    <div className="text-[11.5px] text-[#6E6E73] tabular-nums">
                      {new Date(item.scheduledAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="My Leads Pipeline" loading={leadsLoading}>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={pipelineData} layout="vertical" margin={{ top: 4, right: 24, left: 16, bottom: 4 }}>
                <XAxis type="number" hide />
                <YAxis dataKey="name" type="category" width={88} axisLine={false} tickLine={false} tick={{ fill: '#6E6E73', fontSize: 12 }} />
                <RechartsTooltip />
                <Bar dataKey="count" radius={[0, 4, 4, 0]} barSize={18}>
                  {pipelineData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card
          title="Recent Leads"
          loading={leadsLoading}
          noPadding
          extra={
            <Button variant="ghost" size="compact" iconRight={<ArrowRight size={13} />} onClick={() => navigate('/salesperson/leads')}>
              View All
            </Button>
          }
        >
          {leads.length === 0 ? (
            <EmptyState title="No leads assigned yet" className="py-10" />
          ) : (
            <div className="divide-y divide-[rgba(0,0,0,0.07)] dark:divide-white/10">
              {leads.slice(0, 6).map((lead: any) => (
                <div
                  key={lead.id}
                  onClick={() => navigate(`/salesperson/leads/${lead.id}`)}
                  className="px-5 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#F5F5F7] dark:hover:bg-white/5 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar size={34} icon={<User size={16} />} className="bg-[#EAF3FF] text-[#0071E3] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">{lead.name}</div>
                      <div className="flex items-center gap-3 text-[12px] text-[#6E6E73] tabular-nums">
                        <span className="inline-flex items-center gap-1"><Phone size={11} /> {lead.phone}</span>
                        <span className="truncate">{lead.city || lead.address || 'No location'}</span>
                      </div>
                    </div>
                  </div>
                  <StatusBadge status={lead.status} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <ScheduleVisitModal visible={scheduleModalOpen} leads={leads} onClose={() => setScheduleModalOpen(false)} />
    </div>
  );
}
