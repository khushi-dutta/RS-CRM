// =============================================================================
// Solar Design Studio — Main Page
// =============================================================================

import { useStudioStore } from '../../components/solar-studio/hooks/useStudioStore';
import { useEffect, lazy, Suspense, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Spin } from 'antd';
import { api } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { Wrench, SlidersHorizontal } from 'lucide-react';
import { pendingSave, useDesignStore } from '../../components/solar-studio/store/designStore';
import { useKeyboardShortcuts } from '../../components/solar-studio/hooks/useKeyboardShortcuts';
import TopBar from '../../components/solar-studio/toolbar/TopBar';
import LeftToolbar from '../../components/solar-studio/toolbar/LeftToolbar';
import DesignCanvas from '../../components/solar-studio/canvas/DesignCanvas';
import RightPanel from '../../components/solar-studio/panels/RightPanel';
import SLDView from '../../components/solar-studio/views/SLDView';
import LocationSelector from '../../components/solar-studio/LocationSelector';
import ProjectSetupWizard from '../../components/solar-studio/ProjectSetupWizard';
import AutoStringModal from '../../components/solar-studio/panels/AutoStringModal';
import StudioBackground from '../../components/solar-studio/StudioBackground';
import TextFormatToolbar from '../../components/solar-studio/toolbar/TextFormatToolbar';
import '../../components/solar-studio/StudioStyles.css';

const ThreeJSView = lazy(() => import('../../components/solar-studio/views/ThreeJSView'));
const CADEditorView = lazy(() => import('../../components/solar-studio/views/CADEditorView'));

interface Lead {
  id: string;
  name: string;
  address?: string | null;
  city?: string | null;
  lat?: number | null;
  lng?: number | null;
  customer?: unknown;
}

const canOpenLead = (role?: string) => ['SALESPERSON', 'DEALER_ADMIN', 'ADMIN'].includes(role ?? '');

export default function StudioPage() {
  const { designId } = useParams<{ designId: string }>();
  const [searchParams] = useSearchParams();
  const leadId = searchParams.get('leadId');
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isDemo = pathname.startsWith('/demo');
  const role = useAuthStore((s) => s.user?.role);
  const store = useStudioStore();
  const [showLocationSelector, setShowLocationSelector] = useState(false);
  const [showAutoString, setShowAutoString] = useState(false);
  const [lead, setLead] = useState<Lead | null>(null);
  const [opening, setOpening] = useState<'busy' | 'ready' | 'failed'>('busy');

  // Keyboard shortcuts
  useKeyboardShortcuts();

  // Open the design in the address, else the lead's latest one, else an empty studio
  useEffect(() => {
    const studio = useDesignStore.getState();
    if (designId && studio.projectId === designId) {
      setOpening('ready'); // just saved for the first time, which put its id in the address
      return;
    }
    let active = true;
    const open = async () => {
      setOpening('busy');
      setLead(null);
      studio.startDesign();
      await pendingSave();
      if (!active) return;
      let id = designId;
      if (leadId) {
        const [leadAnswer, designs] = await Promise.all([
          api.get(`/leads/${leadId}`),
          id ? null : api.get('/solar-projects', { params: { leadId } }),
        ]);
        if (!active) return;
        setLead(leadAnswer.data.data);
        id ??= designs?.data.data[0]?.id;
        if (!id) studio.startDesign(leadAnswer.data.data);
      }
      if (id && !(await studio.loadDesign(id))) throw new Error('Design not opened');
      if (!active) return;
      setShowLocationSelector(!useDesignStore.getState().locationData);
      setOpening('ready');
    };
    // A design that did not open must not look like an empty one: saving that would hide the real one
    open().catch(() => { if (active) setOpening('failed'); });
    return () => { active = false; };
  }, [designId, leadId]);

  // Keep the last changes when the studio is left
  useEffect(() => () => {
    const studio = useDesignStore.getState();
    if (studio.isDirty) void studio.saveDesign({ quiet: true });
  }, []);

  // Auto-save debounce. The whole store is watched, so any edit restarts the wait.
  useEffect(() => {
    if (opening !== 'ready' || !store.isDirty) return;
    const timer = setTimeout(() => void store.saveDesign({ quiet: true }), 3000);
    return () => clearTimeout(timer);
  }, [opening, store.isDirty, store.saveFailed, store.roofs, store.obstructions, store.subArrays,
      store.inverters, store.dimensions, store.textBlocks, store.locationData, store.projectConfig,
      store.financeOptions, store.annualConsumptionKwh, store.lastSaved]);

  // After the first save the address names the design, so reloading the page opens it again
  useEffect(() => {
    if (opening !== 'ready' || isDemo || !store.projectId || store.projectId === designId) return;
    navigate(`/studio/${store.projectId}${leadId ? `?leadId=${leadId}` : ''}`, { replace: true });
  }, [opening, isDemo, store.projectId, designId, leadId, navigate]);

  const handleLocationSelect = (data: { address: string; lat: number; lng: number; elevation: number; imageUrl: string }) => {
    store.setLocationData(data);
    setShowLocationSelector(false);
  };

  const linkedLead = leadId ?? store.leadId;
  const canPropose = !!linkedLead && !lead?.customer && canOpenLead(role);

  const handleBack = () => {
    if (isDemo) navigate('/demo');
    else if (linkedLead && canOpenLead(role)) navigate(`/salesperson/leads/${linkedLead}`);
    else navigate('/');
  };

  const handleUseInProposal = async () => {
    const id = await store.saveDesign({ quiet: true });
    if (id) navigate(`/salesperson/solar-designer?leadId=${linkedLead}&designId=${id}`);
  };

  if (opening !== 'ready') {
    return (
      <div className="studio-container" style={{ alignItems: 'center', justifyContent: 'center', gap: 16, color: '#cbd5e1' }}>
        {opening === 'busy' ? <Spin size="large" /> : (
          <>
            <div>This design could not be opened.</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="topbar-action-btn" onClick={() => window.location.reload()}>Try again</button>
              <button className="topbar-action-btn" onClick={handleBack}>Go back</button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="studio-container">
      <StudioBackground />
      {!store.projectConfig && <ProjectSetupWizard />}
      {showAutoString && <AutoStringModal onClose={() => setShowAutoString(false)} />}

      {store.projectConfig && showLocationSelector && (
        <LocationSelector
          onClose={() => setShowLocationSelector(false)}
          onLocationSelect={handleLocationSelect}
          initial={store.locationData ?? { lat: lead?.lat, lng: lead?.lng, address: lead?.address || lead?.city }}
        />
      )}
      
      <TopBar
        onOpenLocationSelector={() => setShowLocationSelector(true)}
        onBack={handleBack}
        onUseInProposal={canPropose ? handleUseInProposal : undefined}
      />
      <div className="studio-body" data-mobile-drawer={store.mobileDrawer ?? 'none'}>
        {/* Backdrop shown behind slide-in drawers on mobile */}
        <div
          className={`studio-mobile-backdrop ${store.mobileDrawer ? 'visible' : ''}`}
          onClick={() => store.setMobileDrawer(null)}
          aria-hidden={!store.mobileDrawer}
        />

        <LeftToolbar onOpenAutoString={() => setShowAutoString(true)} />
        <TextFormatToolbar />

        <div className="studio-canvas-area">
          {store.viewMode === '2d' && <DesignCanvas />}

          {store.viewMode === '3d' && (
            <Suspense fallback={
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
                <div style={{ color: '#94a3b8', fontSize: 14 }}>Loading 3D View...</div>
              </div>
            }>
              <ThreeJSView />
            </Suspense>
          )}

          {store.viewMode === 'sld' && <SLDView />}

          {store.viewMode === 'cad' && (
            <Suspense fallback={
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
                <div style={{ color: '#94a3b8', fontSize: 14 }}>Loading CAD Editor...</div>
              </div>
            }>
              <CADEditorView />
            </Suspense>
          )}
        </div>

        <RightPanel onOpenLocation={() => setShowLocationSelector(true)} onOpenAutoString={() => setShowAutoString(true)} />
      </div>

      {/* Mobile bottom navigation — only visible on small screens (CSS controlled) */}
      <nav className="studio-mobile-nav" aria-label="Studio navigation">
        <button
          className={`mobile-nav-btn ${store.mobileDrawer === 'tools' ? 'active' : ''}`}
          onClick={() => store.setMobileDrawer(store.mobileDrawer === 'tools' ? null : 'tools')}
        >
          <Wrench size={20} />
          <span>Tools</span>
        </button>

        <div className="mobile-nav-views">
          {(['2d', '3d', 'sld', 'cad'] as const).map(mode => (
            <button
              key={mode}
              className={`mobile-nav-view-btn ${store.viewMode === mode ? 'active' : ''}`}
              onClick={() => store.setViewMode(mode)}
            >
              {mode === 'sld' ? 'Wiring' : mode.toUpperCase()}
            </button>
          ))}
        </div>

        <button
          className={`mobile-nav-btn ${store.mobileDrawer === 'properties' ? 'active' : ''}`}
          onClick={() => store.setMobileDrawer(store.mobileDrawer === 'properties' ? null : 'properties')}
        >
          <SlidersHorizontal size={20} />
          <span>Details</span>
        </button>
      </nav>
    </div>
  );
}
