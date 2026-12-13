import React from 'react';
import dayjs from 'dayjs';
import { Alert } from 'antd';
import { ClipboardList, Hammer, CalendarDays, CheckCircle2, Cloud, Sun, CloudRain, Map as MapIcon } from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup, Polyline } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';
import { useQuery } from '@tanstack/react-query';
import backendApi from '../../lib/axios';
import { useNavigate } from 'react-router-dom';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const DefaultIcon = L.icon({
  iconUrl: icon,
  shadowUrl: iconShadow,
  iconAnchor: [12, 41],
});
L.Marker.prototype.options.icon = DefaultIcon;

const Dashboard: React.FC = () => {
  const navigate = useNavigate();

  usePageHeader({
    breadcrumbs: ['Installation', 'Overview'],
    title: 'Installation Overview',
    primaryAction: (
      <Button
        variant="primary"
        size="compact"
        icon={<MapIcon size={14} strokeWidth={1.75} />}
        onClick={() => navigate('/installation/map')}
      >
        Today's Route
      </Button>
    ),
  });

  const { data: customers = [], isLoading: statsLoading, isError } = useQuery<any[]>({
    queryKey: ['installation-my-customers'],
    queryFn: async () => (await backendApi.get('/installation/my-customers')).data.data,
    refetchInterval: 30000,
  });
  const { data: route = [], isLoading: routeLoading } = useQuery<any[]>({
    queryKey: ['installation-route'],
    queryFn: async () => (await backendApi.get('/installation/my-route')).data.data,
    refetchInterval: 60000,
  });

  const atStage = (stage: string) => customers.filter((c) => c.stage === stage);
  const upcoming = [...atStage('INSTALLATION'), ...atStage('MATERIAL')];
  const toDo = route.filter((v) => v.status !== 'COMPLETED');
  const mapped = toDo.filter((v) => v.lat && v.lng);
  const points: [number, number][] = mapped.map((v) => [v.lat, v.lng]);
  const stats = {
    pendingSurveys: atStage('SURVEY').length,
    pendingInstalls: atStage('INSTALLATION').length,
    todaysVisits: toDo.length,
    completedMonth: customers.filter((c) => c.installedAt && dayjs(c.installedAt).isSame(dayjs(), 'month')).length,
  };
  const openSite = (v: any) =>
    navigate(v.type === 'SITE_SURVEY' ? `/installation/survey/${v.customerId}` : `/installation/complete/${v.customerId}`);

  const { data: weatherData, isLoading: weatherLoading } = useQuery({
    queryKey: ['delhi-weather'],
    queryFn: async () => {
      const res = await fetch(
        'https://api.open-meteo.com/v1/forecast?latitude=28.6139&longitude=77.2090&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Asia%2FKolkata'
      );
      return res.json();
    },
    refetchInterval: 600000,
  });

  const getWeatherIcon = (code: number) => {
    if (code === 0 || code === 1) return <Sun size={28} strokeWidth={1.5} className="text-[#F59E0B]" />;
    if (code >= 50 && code <= 67) return <CloudRain size={28} strokeWidth={1.5} className="text-[#0071E3]" />;
    return <Cloud size={28} strokeWidth={1.5} className="text-[#6E6E73]" />;
  };

  const getWeatherText = (code: number) => {
    if (code === 0 || code === 1) return 'Clear / Sunny';
    if (code >= 50 && code <= 67) return 'Rainy';
    if (code >= 2 && code <= 3) return 'Partly Cloudy';
    return 'Cloudy';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Installation Dashboard
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Field site surveys, material dispatch status, and daily dispatch route
        </p>
      </div>

      {isError && <Alert type="error" showIcon message="Your customers could not be loaded. Please refresh the page." />}

      <KpiStrip cols={4}>
        <KpiCard label="Pending Surveys" value={stats.pendingSurveys} loading={statsLoading} trend="Ready for visit" trendVariant={stats.pendingSurveys > 0 ? 'warning' : 'neutral'} icon={<ClipboardList size={16} strokeWidth={1.5} />} />
        <KpiCard label="Pending Installs" value={stats.pendingInstalls} loading={statsLoading} trend="Parts dispatched" trendVariant="info" icon={<Hammer size={16} strokeWidth={1.5} />} />
        <KpiCard label="Sites Today" value={stats.todaysVisits} loading={routeLoading} hint="Scheduled on route" icon={<CalendarDays size={16} strokeWidth={1.5} />} />
        <KpiCard label="Completed This Month" value={stats.completedMonth} loading={statsLoading} trend="Commissioned" trendVariant="success" icon={<CheckCircle2 size={16} strokeWidth={1.5} />} />
      </KpiStrip>

      <Card
        title="Today's Visits Map"
        subtitle="Click map to open turn-by-turn navigation"
        noPadding
        extra={
          <Button variant="secondary" size="compact" onClick={() => navigate('/installation/map')}>
            Open Route Map
          </Button>
        }
      >
        <div
          style={{ height: '320px', width: '100%', position: 'relative', cursor: 'pointer' }}
          onClick={() => navigate('/installation/map')}
        >
          <MapContainer
            key={points.join('|')}
            {...(points.length > 1 ? { bounds: points } : { center: points[0] || [28.6139, 77.209], zoom: 11 })}
            style={{ height: '100%', width: '100%', zIndex: 0 }}
          >
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            {mapped.map((v) => (
              <Marker key={v.id} position={[v.lat, v.lng]}>
                <Popup>{v.name}</Popup>
              </Marker>
            ))}
            <Polyline positions={points} color="#0071E3" weight={3} dashArray="5, 10" />
          </MapContainer>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card
          title="Material Readiness"
          subtitle="Upcoming installation sites"
          loading={statsLoading}
          noPadding
        >
          {upcoming.length === 0 ? (
            <EmptyState title="No upcoming installations" className="py-8" />
          ) : (
            <div className="divide-y divide-[rgba(0,0,0,0.07)] dark:divide-white/10">
              {upcoming.map((c) => (
                <div key={c.id} className="px-5 py-3 flex justify-between items-center gap-3">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => navigate(`/customer/${c.id}`)}
                      className="bg-transparent border-0 p-0 font-medium text-[#0071E3] hover:underline cursor-pointer text-left truncate block"
                    >
                      {c.name}
                    </button>
                    <span className="text-[12px] text-[#6E6E73] tabular-nums">{c.partCount} BOM parts</span>
                  </div>
                  <StatusBadge
                    status={c.stage === 'INSTALLATION' ? 'APPROVED' : 'PENDING'}
                    label={c.stage === 'INSTALLATION' ? 'Dispatched' : 'Waiting Parts'}
                  />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Site Weather (Delhi)" loading={weatherLoading}>
          <div className="flex flex-col items-center justify-center py-4 text-center space-y-3">
            {weatherData?.current ? (
              <>
                <div className="text-[32px] font-semibold tracking-tight tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                  {weatherData.current.temperature_2m}°C
                </div>
                <div className="flex flex-col items-center gap-1.5">
                  {getWeatherIcon(weatherData.current.weather_code)}
                  <span className="text-[13px] text-[#6E6E73] font-medium">
                    {getWeatherText(weatherData.current.weather_code)}
                  </span>
                </div>
                {weatherData.daily && (
                  <div className="text-[12px] text-[#86868B] flex gap-4 tabular-nums pt-1">
                    <span>Min {weatherData.daily.temperature_2m_min[0]}°C</span>
                    <span>Max {weatherData.daily.temperature_2m_max[0]}°C</span>
                  </div>
                )}
              </>
            ) : (
              <div className="text-[13px] text-[#6E6E73]">Weather data unavailable</div>
            )}
          </div>
        </Card>

        <Card title="Today's Agenda" loading={routeLoading} noPadding>
          {toDo.length === 0 ? (
            <EmptyState title="Nothing scheduled today" className="py-8" />
          ) : (
            <div className="divide-y divide-[rgba(0,0,0,0.07)] dark:divide-white/10">
              {toDo.map((item: any) => (
                <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">{item.name}</div>
                    <div className="flex items-center gap-2 mt-1">
                      {item.scheduledAt && (
                        <span className="text-[12px] text-[#6E6E73] tabular-nums">
                          {dayjs(item.scheduledAt).format('D MMM, hh:mm A')}
                        </span>
                      )}
                      <StatusBadge
                        status={item.type === 'INSTALLATION' ? 'INFO' : 'WARNING'}
                        dot={false}
                        label={item.type === 'INSTALLATION' ? 'Install' : 'Survey'}
                      />
                    </div>
                  </div>
                  <Button variant="secondary" size="compact" onClick={() => openSite(item)}>
                    Open
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

export default Dashboard;
