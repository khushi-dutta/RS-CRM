import { useEffect, useState, useRef } from 'react';
import {
  Button, Card, Typography, Tag, Form, Input, message, Drawer, Space, Divider, Badge,
} from 'antd';
import {
  AimOutlined, EnvironmentOutlined, PlusOutlined, PhoneOutlined,
  CheckCircleOutlined, ClockCircleOutlined, CarOutlined,
  SwapOutlined, WarningOutlined,
  ArrowLeftOutlined, CalendarOutlined
} from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import backendApi from '../../lib/axios';
import VisitOutcomeModal, { VisitOutcome } from '../../components/VisitOutcomeModal';
import { useAuthStore } from '../../store/authStore';
import { errorText } from '../../lib/documents';
import { StartPoint, contactOf, fileTravelLogWhenDone, saveStart, savedStart } from '../../lib/travel';
import dayjs from 'dayjs';

const { Title, Text } = Typography;

// ─── Constants ────────────────────────────────────────────────────────────────
const INDIA = { lat: 22.97, lng: 78.65 };
const NEARBY_METERS = 10000;
const GOOGLE_MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY;
const PROXIMITY_METERS = 200;

const isToday = (visit: any) => dayjs(visit.scheduledAt).isSame(dayjs(), 'day');

function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function fmtDist(m: number) {
  return m < 1000 ? `${m}m` : `${(m / 1000).toFixed(1)}km`;
}

// ─── Google Maps loader ───────────────────────────────────────────────────────
declare global { interface Window { google: any; _gmapsReady: () => void; } }

function useGoogleMaps() {
  const [loaded, setLoaded] = useState(!!window.google?.maps);
  useEffect(() => {
    if (window.google?.maps) { setLoaded(true); return; }
    window._gmapsReady = () => setLoaded(true);
    if (!document.querySelector('#gm-script')) {
      const s = document.createElement('script');
      s.id = 'gm-script';
      s.src = `https://maps.googleapis.com/maps/api/js?key=${GOOGLE_MAPS_KEY}&libraries=geometry&callback=_gmapsReady`;
      s.async = true;
      document.head.appendChild(s);
    }
  }, []);
  return loaded;
}

// ─── Map Component ────────────────────────────────────────────────────────────
interface MapProps {
  start: StartPoint | null;
  visits: any[];
  currentLoc: { lat: number; lng: number } | null;
  navTarget: any | null;
  onRouteReady: (legs: any[], waypointOrder?: number[]) => void;
}

function SalesMap({ start, visits, currentLoc, navTarget, onRouteReady }: MapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInst = useRef<any>(null);
  const renderer = useRef<any>(null);
  const navRenderer = useRef<any>(null);
  const currentMarker = useRef<any>(null);
  const startMarker = useRef<any>(null);

    // Init map once
  useEffect(() => {
    if (!mapRef.current || !window.google || mapInst.current) return;
    mapInst.current = new window.google.maps.Map(mapRef.current, {
      center: start ? { lat: start.lat, lng: start.lng } : INDIA,
      zoom: start ? 11 : 5,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: true,
      zoomControl: true,
    });
    
    // Add Traffic Layer
    const trafficLayer = new window.google.maps.TrafficLayer();
    trafficLayer.setMap(mapInst.current);

    renderer.current = new window.google.maps.DirectionsRenderer({
      suppressMarkers: false,
      polylineOptions: { strokeColor: '#1d4ed8', strokeWeight: 5 },
    });
    renderer.current.setMap(mapInst.current);
    navRenderer.current = new window.google.maps.DirectionsRenderer({
      suppressMarkers: false,
      polylineOptions: { strokeColor: '#16a34a', strokeWeight: 6 },
    });
    navRenderer.current.setMap(mapInst.current);
  }, [window.google?.maps]);

  // Draw full route whenever start or visits change
  useEffect(() => {
    if (!window.google || !mapInst.current) return;

    // Update start marker
    if (startMarker.current) startMarker.current.setMap(null);
    if (start) startMarker.current = new window.google.maps.Marker({
      position: { lat: start.lat, lng: start.lng },
      map: mapInst.current,
      title: start.label,
      icon: {
        path: window.google.maps.SymbolPath.CIRCLE,
        scale: 10,
        fillColor: '#f59e0b',
        fillOpacity: 1,
        strokeColor: '#fff',
        strokeWeight: 2,
      },
      label: { text: 'S', color: '#fff', fontWeight: 'bold', fontSize: '11px' },
    });

    const stops = visits.filter(v => v.lat && v.lng && v.status !== 'COMPLETED');
    // Without a starting point the route begins at the first visit
    const origin = start || stops[0];
    const pending = start ? stops : stops.slice(1);
    if (pending.length === 0) { renderer.current?.setDirections({ routes: [] }); return; }

    const svc = new window.google.maps.DirectionsService();
    const waypoints = pending.slice(0, -1).map((v: any) => ({ location: { lat: v.lat, lng: v.lng }, stopover: true }));
    const dest = pending[pending.length - 1];

    svc.route({
      origin: { lat: origin.lat, lng: origin.lng },
      destination: { lat: dest.lat, lng: dest.lng },
      waypoints,
      optimizeWaypoints: true,
      travelMode: window.google.maps.TravelMode.TWO_WHEELER,
      drivingOptions: {
        departureTime: new Date(),
        trafficModel: 'bestguess'
      }
    }, (res: any, status: any) => {
      if (status === 'OK') {
        renderer.current.setDirections(res);
        onRouteReady(res.routes[0]?.legs || [], start ? res.routes[0]?.waypoint_order : undefined);
      } else {
        // Fallback to driving if TWO_WHEELER not available
        svc.route({
          origin: { lat: origin.lat, lng: origin.lng },
          destination: { lat: dest.lat, lng: dest.lng },
          waypoints,
          optimizeWaypoints: true,
          travelMode: window.google.maps.TravelMode.DRIVING,
          drivingOptions: {
            departureTime: new Date(),
            trafficModel: 'bestguess'
          }
        }, (res2: any, s2: any) => {
          if (s2 === 'OK') { renderer.current.setDirections(res2); onRouteReady(res2.routes[0]?.legs || [], start ? res2.routes[0]?.waypoint_order : undefined); }
        });
      }
    });
  }, [start?.lat, start?.lng, visits.map(v => v.id + v.status).join(',')]);

  // Navigation mode: route from current location to navTarget
  useEffect(() => {
    if (!window.google || !mapInst.current) return;
    if (!navTarget || !currentLoc) { navRenderer.current?.setDirections({ routes: [] }); return; }

    const svc = new window.google.maps.DirectionsService();
    svc.route({
      origin: { lat: currentLoc.lat, lng: currentLoc.lng },
      destination: { lat: navTarget.lat, lng: navTarget.lng },
      travelMode: window.google.maps.TravelMode.TWO_WHEELER,
      drivingOptions: {
        departureTime: new Date(),
        trafficModel: 'bestguess'
      }
    }, (res: any, status: any) => {
      if (status === 'OK') {
        navRenderer.current.setDirections(res);
        mapInst.current.setZoom(15);
        mapInst.current.panTo({ lat: currentLoc.lat, lng: currentLoc.lng });
      } else {
        svc.route({
          origin: { lat: currentLoc.lat, lng: currentLoc.lng },
          destination: { lat: navTarget.lat, lng: navTarget.lng },
          travelMode: window.google.maps.TravelMode.DRIVING,
          drivingOptions: {
            departureTime: new Date(),
            trafficModel: 'bestguess'
          }
        }, (res2: any, s2: any) => {
          if (s2 === 'OK') { navRenderer.current.setDirections(res2); mapInst.current.setZoom(15); }
        });
      }
    });
  }, [navTarget?.id, currentLoc?.lat, currentLoc?.lng]);

  // Live current location marker
  useEffect(() => {
    if (!window.google || !mapInst.current || !currentLoc) return;
    if (currentMarker.current) {
      currentMarker.current.setPosition({ lat: currentLoc.lat, lng: currentLoc.lng });
    } else {
      currentMarker.current = new window.google.maps.Marker({
        position: { lat: currentLoc.lat, lng: currentLoc.lng },
        map: mapInst.current,
        title: 'You are here',
        icon: {
          path: window.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
          scale: 6,
          fillColor: '#2563eb',
          fillOpacity: 1,
          strokeColor: '#fff',
          strokeWeight: 2,
          rotation: 0,
        },
        zIndex: 999,
      });
    }
  }, [currentLoc?.lat, currentLoc?.lng]);

  return <div ref={mapRef} className="w-full h-full" />;
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function VisitMap() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const userId = user?.id;
  const mapsLoaded = useGoogleMaps();

  const [currentLoc, setCurrentLoc] = useState<{ lat: number; lng: number } | null>(null);
  // Where the person was when the page opened; the route is not drawn again for every step they take
  const [openedAt, setOpenedAt] = useState<{ lat: number; lng: number } | null>(null);
  const [chosenStart, setChosenStart] = useState<StartPoint | null>(() => savedStart(userId));
  const [changeStartOpen, setChangeStartOpen] = useState(false);
  const [customStartForm] = Form.useForm();

  // Navigation mode
  const [navTarget, setNavTarget] = useState<any>(null);
  const [navLegs, setNavLegs] = useState<any[]>([]);
  const [optimizedOrder, setOptimizedOrder] = useState<number[]>([]);

  // Distances — recalculated from currentLoc OR startLocation
  const [distances, setDistances] = useState<Record<string, number>>({});
  
  // Outcome modal
  const [outcomeVisit, setOutcomeVisit] = useState<any>(null);

  const { data: route, isError: routeFailed } = useQuery({
    queryKey: ['my-route'],
    queryFn: async () => (await backendApi.get('/visits/my-route')).data as { data: any[]; office: { lat: number; lng: number } | null },
    refetchInterval: 60000,
  });
  const routeData = route?.data;
  const startLocation: StartPoint | null =
    chosenStart ||
    (route?.office ? { ...route.office, label: 'Office' } : openedAt ? { ...openedAt, label: 'My location' } : null);

  const todayVisits: any[] = (() => {
    let api = (routeData || []).filter(isToday);
    
    const pending = api.filter((v: any) => v.lat && v.lng && v.status !== 'COMPLETED');
    const others = api.filter((v: any) => !v.lat || !v.lng || v.status === 'COMPLETED');
    
    // Sort pending based on optimized order from DirectionsService
    // The order belongs to the last drawn route, so skip it until the map has redrawn after a change
    if (pending.length > 1 && optimizedOrder.length === pending.length - 1) {
      // The last element is the destination, which is not in waypoint_order
      const targetDest = pending[pending.length - 1];
      const waypointsUnsorted = pending.slice(0, -1);
      const waypointsSorted = optimizedOrder.map(i => waypointsUnsorted[i]);
      api = [...waypointsSorted, targetDest, ...others];
    }
    
    return api;
  })();

  // Visits of other days that are close to where the person is, or to a stop they make today
  const todayStops = todayVisits.filter((v) => v.lat && v.lng);
  const places = [...(currentLoc ? [currentLoc] : startLocation ? [startLocation] : []), ...todayStops];
  const nearbyVisits: any[] = (routeData || [])
    .filter((v: any) => !isToday(v) && v.lat && v.lng)
    .map((v: any) => ({ visit: v, meters: Math.min(...places.map((p) => haversine(p.lat, p.lng, v.lat, v.lng))) }))
    .filter(({ meters }) => meters <= NEARBY_METERS)
    .sort((a, b) => a.meters - b.meters)
    .map(({ visit }) => visit);

  // Recalculate distances whenever currentLoc OR startLocation changes
  useEffect(() => {
    const origin = currentLoc || startLocation;
    if (!origin) return setDistances({});
    const dists: Record<string, number> = {};
    [...todayVisits, ...nearbyVisits].forEach((v: any) => {
      if (v.lat && v.lng) dists[v.id] = Math.round(haversine(origin.lat, origin.lng, v.lat, v.lng));
    });
    setDistances(dists);
  }, [currentLoc?.lat, currentLoc?.lng, startLocation?.lat, startLocation?.lng, routeData]);

  // GPS tracking
  useEffect(() => {
    if (!navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCurrentLoc(here);
        setOpenedAt((first) => first || here);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000 }
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  const isNearby = (v: any) => {
    if (!currentLoc || !v.lat || !v.lng) return false;
    return haversine(currentLoc.lat, currentLoc.lng, v.lat, v.lng) <= PROXIMITY_METERS;
  };

  // Next pending visit (nearest)
  const nextVisit = todayVisits.find(v => v.status !== 'COMPLETED' && v.lat && v.lng);

  const addToTodayMutation = useMutation({
    mutationFn: (visitId: string) => backendApi.patch(`/visits/${visitId}`, { scheduledAt: new Date().toISOString() }),
    onSuccess: () => {
      message.success('Added to today\'s route!');
      queryClient.invalidateQueries({ queryKey: ['my-route'] });
    },
    onError: (err: any) => message.error(errorText(err, 'Could not move the visit to today')),
  });

  const endVisit = (visit: any) => {
    // After the deal is closed there is no outcome to record: the visit page ends it
    if (visit.leadId && !visit.lead?.customerId) setOutcomeVisit(visit);
    else navigate(`/salesperson/visits/${visit.id}`);
  };

  const handleOutcomeSaved = (outcome: VisitOutcome) => {
    const visit = outcomeVisit;
    setOutcomeVisit(null);
    setNavTarget(null);
    queryClient.invalidateQueries({ queryKey: ['my-route'] });
    queryClient.invalidateQueries({ queryKey: ['lead', visit.leadId] });
    // Only a salesperson claims petrol for these visits, not an admin looking at them
    if (userId && user?.role === 'SALESPERSON') {
      fileTravelLogWhenDone(userId).then(
        (done) => done && message[done.filed ? 'success' : 'info'](done.text),
        () => message.warning('The daily travel log could not be submitted')
      );
    }
    if (outcome === 'AGREED') navigate(`/salesperson/leads/${visit.leadId}?closeDeal=1`);
  };

  const statusColor: Record<string, string> = { SCHEDULED: 'default', COMPLETED: 'green', CHECKED_IN: 'blue' };

  const outcomeModal = (
    <VisitOutcomeModal visit={outcomeVisit} onClose={() => setOutcomeVisit(null)} onSaved={handleOutcomeSaved} />
  );

  // ── Navigation mode UI ──────────────────────────────────────────────────────
  if (navTarget) {
    const leg = navLegs[0];
    return (
      <div className="flex flex-col h-[calc(100vh-80px)]">
        {/* Nav Header */}
        <div className="flex items-center gap-3 p-3 bg-blue-600 text-white flex-shrink-0">
          <Button aria-label="Stop navigation" icon={<ArrowLeftOutlined />} type="text" className="text-white hover:text-blue-200" onClick={() => { setNavTarget(null); setNavLegs([]); }} />
          <div className="flex-1 min-w-0">
            <div className="font-bold text-base truncate">{contactOf(navTarget).name}</div>
            <div className="text-xs opacity-80 truncate">{navTarget.address}</div>
          </div>
          {leg && (
            <div className="text-right">
              <div className="font-bold text-lg">{leg.distance?.text}</div>
              <div className="text-xs opacity-80">{leg.duration?.text}</div>
            </div>
          )}
        </div>

        {/* Turn-by-turn steps */}
        {leg?.steps?.length > 0 && (
          <div className="bg-blue-50 dark:bg-blue-900/20 px-4 py-2 flex-shrink-0 border-b border-blue-200 overflow-x-auto">
            <div className="flex gap-3 text-xs text-blue-800 dark:text-blue-300 whitespace-nowrap">
              {leg.steps.slice(0, 4).map((step: any, i: number) => (
                <span key={i} className="flex items-center gap-1">
                  <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-[10px]">{i + 1}</span>
                  <span dangerouslySetInnerHTML={{ __html: step.instructions?.replace(/<[^>]+>/g, '') || '' }} />
                  <span className="text-blue-600 dark:text-blue-400 font-medium">({step.distance?.text})</span>
                  {i < 3 && <span className="text-blue-400">→</span>}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Full screen map in nav mode */}
        <div className="flex-1 min-h-0">
          {mapsLoaded ? (
            <SalesMap
              start={startLocation}
              visits={todayVisits}
              currentLoc={currentLoc}
              navTarget={navTarget}
              onRouteReady={(legs, order) => {
                setNavLegs(legs);
                if (order) setOptimizedOrder(order);
              }}
            />
          ) : <div className="w-full h-full flex items-center justify-center text-gray-500 dark:text-gray-400">Loading map...</div>}
        </div>

        {/* Bottom: proximity unlock */}
        <div className="p-4 bg-white dark:bg-apple-cardDark border-t flex-shrink-0">
          {isNearby(navTarget) ? (
            <Button
              type="primary"
              size="large"
              block
              icon={<CheckCircleOutlined />}
              className="h-12 bg-blue-600 hover:bg-blue-500 border-none text-base font-semibold"
              onClick={() => endVisit(navTarget)}
            >
              You've arrived — Log Outcome
            </Button>
          ) : (
            <div className="text-center">
              <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">{distances[navTarget.id] !== undefined ? fmtDist(distances[navTarget.id]) : '...'}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">to destination • Log Outcome unlocks within 200m</div>
            </div>
          )}
        </div>
        {outcomeModal}
      </div>
    );
  }

  // ── Normal route view ───────────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-4 min-h-[calc(100vh-110px)] lg:h-[calc(100vh-104px)]">
      {/* Header */}
      <div className="flex justify-between items-center flex-shrink-0 flex-wrap gap-2">
        <div>
          <Title level={4} className="!mb-0">Today's Sales Route</Title>
          <Text type="secondary" className="text-xs">
            <EnvironmentOutlined className="mr-1" />
            From: <span className="font-medium text-blue-600 dark:text-blue-400">{startLocation?.label || 'no starting point yet'}</span>
          </Text>
        </div>
        <Space wrap>
          <Button
            icon={<SwapOutlined />}
            onClick={() => {
              customStartForm.setFieldsValue({ label: startLocation?.label, lat: startLocation?.lat, lng: startLocation?.lng });
              setChangeStartOpen(true);
            }}
          >
            {startLocation ? 'Change Start' : 'Set Start'}
          </Button>
          <Tag color={currentLoc ? 'green' : 'orange'} icon={<AimOutlined />}>
            {currentLoc ? 'GPS Active' : 'No GPS'}
          </Tag>
          {nextVisit && (
            <Button
              type="primary"
              icon={<CarOutlined />}
              onClick={() => window.open(`https://www.google.com/maps/dir/?api=1&destination=${nextVisit.lat},${nextVisit.lng}&dir_action=navigate`, '_blank')}
              className="bg-blue-600 hover:bg-blue-500 border-none"
            >
              Navigate to Next
            </Button>
          )}
        </Space>
      </div>

      <div className="flex flex-col lg:flex-row gap-4 flex-1 min-h-0">
        {/* Map */}
        <div className="h-[340px] sm:h-[420px] lg:h-auto lg:flex-1 rounded-xl overflow-hidden shadow-sm min-h-[300px] lg:min-h-0 bg-slate-100">
          {mapsLoaded ? (
            <SalesMap
              start={startLocation}
              visits={todayVisits}
              currentLoc={currentLoc}
              navTarget={null}
              onRouteReady={(legs, order) => {
                setNavLegs(legs);
                if (order) setOptimizedOrder(order);
              }}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-gray-500 dark:text-gray-400">
              <div className="text-center"><CarOutlined className="text-4xl mb-2" /><div>Loading Google Maps...</div></div>
            </div>
          )}
        </div>

        {/* Side Panel */}
        <div className="w-full lg:w-[380px] flex flex-col gap-3 lg:overflow-y-auto lg:pr-1">
          {/* Today's Visits */}
          <Card
            title={<span className="font-semibold">Today's Sales Visits <Badge count={todayVisits.length} className="ml-2" /></span>}
            size="small"
          >
            <div className="space-y-3">
              {todayVisits.map((v: any, idx: number) => {
                const dist = distances[v.id];
                const near = isNearby(v);
                // Without a map position the 200m check is impossible, and after check-in it is already done
                const canEnd = near || v.status === 'CHECKED_IN' || !v.lat || !v.lng;
                return (
                  <div key={v.id} className={`p-3 rounded-lg border transition-all ${near ? 'border-blue-400 bg-blue-50 dark:bg-blue-900/20' : 'border-transparent bg-slate-50 dark:bg-white/5'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <div className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs flex items-center justify-center font-bold flex-shrink-0">{idx + 1}</div>
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate" title={contactOf(v).name}>{contactOf(v).name}</div>
                          <div className="text-xs text-gray-500 dark:text-gray-400 truncate" title={v.address}>{v.address}</div>
                          {v.scheduledAt && (
                            <div className="text-xs text-blue-600 dark:text-blue-400 mt-0.5">
                              <ClockCircleOutlined className="mr-1" />{dayjs(v.scheduledAt).format('hh:mm A')}
                            </div>
                          )}
                        </div>
                      </div>
                      <Tag color={statusColor[v.status] || 'default'} className="text-xs flex-shrink-0">{v.status}</Tag>
                    </div>

                    <div className={`text-xs mt-2 font-medium flex items-center gap-1 ${near ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 dark:text-gray-400'}`}>
                      <EnvironmentOutlined />
                      {!v.lat || !v.lng ? 'No map position for this address' : `${dist !== undefined ? fmtDist(dist) : '...'} away`}
                      {near && <span className="text-blue-600 dark:text-blue-400 font-bold"> — You're here!</span>}
                    </div>

                    <div className="flex flex-wrap gap-2 mt-2">
                      <Button size="small" icon={<PhoneOutlined />} href={`tel:${contactOf(v).phone}`} className="flex-1 min-w-[70px] flex items-center justify-center">Call</Button>
                      {v.status !== 'COMPLETED' && (
                        <Button
                          size="small"
                          icon={<CarOutlined />}
                          className="flex-1 min-w-[90px] flex items-center justify-center"
                          onClick={() => window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(v.lat && v.lng ? `${v.lat},${v.lng}` : v.address)}&dir_action=navigate`, '_blank')}
                        >
                          Navigate
                        </Button>
                      )}
                      <Button
                        size="small"
                        type="primary"
                        icon={<CheckCircleOutlined />}
                        disabled={!canEnd || v.status === 'COMPLETED'}
                        className="flex-[1.5] min-w-[100px] flex items-center justify-center"
                        onClick={() => endVisit(v)}
                      >
                        {v.status === 'COMPLETED' ? 'Done' : canEnd ? 'Outcome' : `${dist !== undefined ? fmtDist(dist) : '?'}`}
                      </Button>
                    </div>
                    {!canEnd && v.status !== 'COMPLETED' && (
                      <div className="text-xs text-orange-700 dark:text-orange-400 mt-1 flex items-center gap-1">
                        <WarningOutlined /> Within 200m to log outcome
                      </div>
                    )}
                  </div>
                );
              })}
              {todayVisits.length === 0 && <div className="text-center text-gray-500 dark:text-gray-400 py-4 text-sm">{routeFailed ? 'Your visits could not be loaded' : 'No sales visits today'}</div>}
            </div>
          </Card>

          {/* Nearby from Other Days */}
          <Card title={<span className="font-semibold text-sm">Nearby — Other Days <Badge count={nearbyVisits.length} className="ml-2" /></span>} size="small">
            <div className="space-y-3">
              {nearbyVisits.map((v: any) => {
                const dist = distances[v.id];
                return (
                  <div key={v.id} className="p-3 rounded-lg bg-slate-50 dark:bg-white/5 border border-transparent">
                    <div className="font-semibold text-sm truncate" title={contactOf(v).name}>{contactOf(v).name}</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400 truncate" title={v.address}>{v.address}</div>
                    <div className="text-xs text-purple-600 dark:text-purple-300 mt-0.5"><CalendarOutlined className="mr-1" />{dayjs(v.scheduledAt).format('MMM DD')}</div>
                    {dist !== undefined && (
                      <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5"><EnvironmentOutlined className="mr-1" />{fmtDist(dist)} away</div>
                    )}
                    <div className="flex flex-wrap gap-2 mt-2">
                      <Button size="small" icon={<PhoneOutlined />} href={`tel:${contactOf(v).phone}`} className="flex-1 min-w-[70px] flex items-center justify-center">Call</Button>
                      <Button size="small" icon={<PlusOutlined />} className="flex-[1.5] min-w-[110px] flex items-center justify-center" onClick={() => addToTodayMutation.mutate(v.id)} loading={addToTodayMutation.isPending}>Add to Today</Button>
                    </div>
                  </div>
                );
              })}
              {nearbyVisits.length === 0 && (
                <div className="text-center text-gray-500 dark:text-gray-400 py-4 text-sm">
                  {places.length ? 'No visits of other days within 10 km' : 'Turn on location to see which visits are near you'}
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Change Start Drawer */}
      <Drawer
        title="Change Starting Location"
        placement="right"
        width={400}
        open={changeStartOpen}
        onClose={() => setChangeStartOpen(false)}
        extra={
          <Button type="primary" onClick={async () => {
            const vals = await customStartForm.validateFields().catch(() => null);
            if (!vals) return;
            const start = { lat: parseFloat(vals.lat), lng: parseFloat(vals.lng), label: vals.label };
            saveStart(userId, start);
            setChosenStart(start);
            setChangeStartOpen(false);
            message.success('Starting point saved');
          }}>
            Set & Recalculate
          </Button>
        }
      >
        <Form form={customStartForm} layout="vertical">
          <div className="mb-4 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-lg text-xs text-amber-700 dark:text-amber-300">
            The route starts at the office, or where you are when the office has no saved place. What you set here is kept on this device and used for your travel log too.
          </div>
          <Form.Item label="Location Name" name="label" rules={[{ required: true }]}>
            <Input placeholder="e.g. Home, Client Office..." />
          </Form.Item>
          <Form.Item label="Latitude" name="lat" rules={[{ required: true }]}>
            <Input type="number" step="any" />
          </Form.Item>
          <Form.Item label="Longitude" name="lng" rules={[{ required: true }]}>
            <Input type="number" step="any" />
          </Form.Item>
          <Divider />
          <Button block icon={<AimOutlined />} onClick={() => {
            if (currentLoc) customStartForm.setFieldsValue({ lat: currentLoc.lat, lng: currentLoc.lng, label: 'My Current Location' });
            else message.warning('GPS not available yet');
          }}>
            Use My Current GPS Location
          </Button>
          {chosenStart && (
            <Button block className="mt-2" onClick={() => {
              saveStart(userId, null);
              setChosenStart(null);
              setChangeStartOpen(false);
            }}>
              Go Back to the Default
            </Button>
          )}
        </Form>
      </Drawer>

      {outcomeModal}
    </div>
  );
}
