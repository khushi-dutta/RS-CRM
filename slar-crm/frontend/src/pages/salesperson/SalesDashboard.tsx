import { Avatar } from 'antd';
import { Map, MapPin, Calendar, Trophy, Plus, Phone, ArrowRight, User } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import backendApi from '../../lib/axios';
import { useNavigate } from 'react-router-dom';
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip as RechartsTooltip, ResponsiveContainer, Cell } from 'recharts';
import { useState } from 'react';
import dayjs from 'dayjs';
import { ScheduleVisitModal } from '../../components/ScheduleVisitModal';
import { MapContainer, TileLayer, Polygon } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

/** A zone's corners as [lat, lng], or null when the zone was saved without an area. */
const zoneCorners = (coordinates: unknown): [number, number][] | null =>
  Array.isArray(coordinates) &&
  coordinates.length >= 3 &&
  coordinates.every((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]))
    ? (coordinates as [number, number][])
    : null;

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

  const routeQuery = useQuery({
    queryKey: ['my-route'],
    queryFn: async () => (await backendApi.get('/visits/my-route')).data.data,
    refetchInterval: 30000,
  });

  const leadsQuery = useQuery({
    queryKey: ['my-leads-summary'],
    queryFn: async () => (await backendApi.get('/leads', { params: { limit: 6 } })).data.data.leads,
    refetchInterval: 30000,
  });

  const statsQuery = useQuery({
    queryKey: ['sales-dashboard-stats'],
    queryFn: async () => (await backendApi.get('/visits/dashboard-stats')).data.data,
    refetchInterval: 30000,
  });

  const { data: routeData, isLoading: routeLoading } = routeQuery;
  const { data: leadsData, isLoading: leadsLoading } = leadsQuery;
  const { data: salesStats, isLoading: statsLoading } = statsQuery;

  // The route holds every open visit, whatever its date
  const visits = (routeData || []).filter((v: any) => dayjs(v.scheduledAt).isSame(dayjs(), 'day'));
  const leads = leadsData || [];

  // Counted on the server over every lead, not only the ones loaded here
  const leadCounts = salesStats?.leadCounts ?? {};
  const pipelineData = [
    { name: 'New', count: leadCounts.NEW ?? 0, color: '#86868B' },
    { name: 'Follow-up', count: leadCounts.FOLLOW_UP ?? 0, color: '#0071E3' },
    { name: 'Scheduled', count: leadCounts.VISIT_SCHEDULED ?? 0, color: '#F59E0B' },
    { name: 'Proposal', count: leadCounts.PROPOSAL_SENT ?? 0, color: '#6366F1' },
    { name: 'Negotiation', count: leadCounts.NEGOTIATION ?? 0, color: '#EC4899' },
    { name: 'Won', count: leadCounts.WON ?? 0, color: '#22C55E' },
  ];

  const zone = salesStats?.zone;
  const corners = zoneCorners(zone?.coordinates);

  const sparklineData = salesStats?.weeklyActivity || [];
  const distanceTraveled = Number(salesStats?.distanceTodayKm ?? 0).toFixed(1);
  const closestLead = salesStats?.closestLead
    ? {
        name: salesStats.closestLead.name,
        hint:
          salesStats.closestLead.distanceKm !== null
            ? `${salesStats.closestLead.distanceKm} km away`
            : 'Location coordinates pending',
      }
    : null;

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

      <LoadError queries={[statsQuery, routeQuery, leadsQuery]} message="Your overview could not be loaded" />

      <KpiStrip cols={4}>
        <KpiCard label="Distance Today" value={salesStats ? `${distanceTraveled} km` : '—'} loading={statsLoading} failed={statsQuery.isLoadingError} hint="Logged check-in route" icon={<Map size={16} strokeWidth={1.5} />} />
        <KpiCard
          label="Closest Unvisited Lead"
          value={salesStats ? closestLead?.name || 'None' : '—'}
          loading={statsLoading}
          failed={statsQuery.isLoadingError}
          hint={salesStats ? closestLead?.hint ?? 'Queue clear' : undefined}
          icon={<MapPin size={16} strokeWidth={1.5} />}
        />
        <KpiCard label="Today's Visits" value={visits.length} loading={routeLoading} failed={routeQuery.isLoadingError} trend="Scheduled stops" trendVariant="info" icon={<Calendar size={16} strokeWidth={1.5} />} onClick={() => navigate('/salesperson/route')} />
        <KpiCard label="Won This Month" value={salesStats?.wonThisMonth ?? '—'} loading={statsLoading} failed={statsQuery.isLoadingError} trend="Closed deals" trendVariant="success" icon={<Trophy size={16} strokeWidth={1.5} />} />
      </KpiStrip>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Weekly Activity" subtitle="This week vs prior week" loading={statsLoading} failed={statsQuery.isLoadingError}>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sparklineData}>
                <Line type="monotone" dataKey="current" stroke="#0071E3" strokeWidth={2.5} dot={false} />
                <Line type="monotone" dataKey="prev" stroke="#8E8E93" strokeWidth={2} strokeDasharray="4 4" dot={false} />
                <RechartsTooltip />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="flex justify-center gap-5 text-[12px] mt-2 text-[#6E6E73]">
            <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#0071E3]" /> This Week</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 border-b border-dashed border-[#86868B]" /> Last Week</span>
          </div>
        </Card>

        <Card
          title="My Territory Zone"
          subtitle={zone ? [...new Set([zone.name, zone.city])].filter(Boolean).join(' · ') : undefined}
          loading={statsLoading}
          empty={!corners}
          emptyTitle={!salesStats ? 'Could not load your zone' : zone ? 'No map area saved for this zone' : 'No zone assigned'}
          emptyDescription={!salesStats ? undefined : zone ? 'An admin can set it in System Settings' : 'Ask an admin to assign you a zone'}
        >
          {corners && (
          <div
            className="h-48 w-full rounded-[8px] overflow-hidden relative cursor-pointer border border-[rgba(0,0,0,0.07)]"
            onClick={() => navigate('/salesperson/route')}
          >
            <MapContainer
              key={JSON.stringify(corners)}
              bounds={corners}
              zoomControl={false}
              scrollWheelZoom={false}
              dragging={false}
              style={{ height: '100%', width: '100%', zIndex: 0 }}
            >
              <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <Polygon positions={corners} pathOptions={{ color: '#0071E3', fillColor: '#0071E3', fillOpacity: 0.16 }} />
            </MapContainer>
          </div>
          )}
        </Card>

        <Card
          title="Today's Route"
          loading={routeLoading}
          failed={routeQuery.isLoadingError}
          noPadding
          extra={
            <Button variant="ghost" size="compact" onClick={() => navigate('/salesperson/route')}>
              Open Map
            </Button>
          }
        >
          {visits.length === 0 ? (
            <EmptyState title="No visits scheduled today" className="py-8" />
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
        <Card title="My Leads Pipeline" loading={statsLoading} empty={!salesStats} emptyTitle="Could not load the pipeline">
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
          failed={leadsQuery.isLoadingError}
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
              {leads.map((lead: any) => (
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

      <ScheduleVisitModal visible={scheduleModalOpen} onClose={() => setScheduleModalOpen(false)} />
    </div>
  );
}
