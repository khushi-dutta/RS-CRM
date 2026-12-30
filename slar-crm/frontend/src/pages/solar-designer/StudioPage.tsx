// =============================================================================
// Solar Design Studio — Main Page
// =============================================================================

import { useEffect, lazy, Suspense, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useDesignStore } from '../../components/solar-studio/store/designStore';
import { useKeyboardShortcuts } from '../../components/solar-studio/hooks/useKeyboardShortcuts';
import TopBar from '../../components/solar-studio/toolbar/TopBar';
import LeftToolbar from '../../components/solar-studio/toolbar/LeftToolbar';
import DesignCanvas from '../../components/solar-studio/canvas/DesignCanvas';
import RightPanel from '../../components/solar-studio/panels/RightPanel';
import SLDView from '../../components/solar-studio/views/SLDView';
import LocationSelector from '../../components/solar-studio/LocationSelector';
import ProjectSetupWizard from '../../components/solar-studio/ProjectSetupWizard';
import SolarDebugPanel from '../../components/solar-studio/toolbar/SolarDebugPanel';
import TextFormatToolbar from '../../components/solar-studio/toolbar/TextFormatToolbar';
import '../../components/solar-studio/StudioStyles.css';

const ThreeJSView = lazy(() => import('../../components/solar-studio/views/ThreeJSView'));

export default function StudioPage() {
  const { designId } = useParams<{ designId: string }>();
  const store = useDesignStore();
  const { projectId, isDirty, isSaving, saveError, saveDesign, loadDesign } = store;
  const navigate = useNavigate();
  const [showLocationSelector, setShowLocationSelector] = useState(false);
  const [failedLoad, setFailedLoad] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const openingDesign = !!designId && designId !== projectId;

  // Keyboard shortcuts
  useKeyboardShortcuts();

  useEffect(() => {
    if (!designId || !openingDesign) return;
    const controller = new AbortController();
    setFailedLoad(null);
    void loadDesign(designId, controller.signal).then(loaded => {
      if (!loaded && !controller.signal.aborted) setFailedLoad(designId);
    });
    return () => controller.abort();
  }, [designId, openingDesign, loadDesign, loadAttempt]);

  useEffect(() => {
    if (!designId && projectId) navigate('/studio/' + projectId, { replace: true });
    if (!designId && !projectId && !useDesignStore.getState().locationData) setShowLocationSelector(true);
  }, [designId, projectId, navigate]);

  useEffect(() => {
    if (!isDirty || isSaving || saveError || openingDesign) return;
    const timer = setTimeout(() => void saveDesign(), 3000);
    return () => clearTimeout(timer);
  }, [isDirty, isSaving, saveError, openingDesign, saveDesign, store.roofs, store.obstructions, store.subArrays,
    store.inverters, store.dimensions, store.textBlocks, store.locationData, store.projectConfig]);

  useEffect(() => {
    if (!isDirty && !isSaving) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty, isSaving]);

  const handleLocationSelect = (data: { address: string; lat: number; lng: number; elevation: number; imageUrl: string }) => {
    console.log('Location selected:', data);
    // Store the location data
    store.setLocationData(data);
    setShowLocationSelector(false);
  };

  if (openingDesign) {
    return (
      <div className="p-6" role={failedLoad === designId ? 'alert' : 'status'}>
        {failedLoad === designId ? (
          <>
            <p>The design could not be opened. Check your connection or project access.</p>
            <button type="button" onClick={() => setLoadAttempt(attempt => attempt + 1)}>Retry</button>
          </>
        ) : 'Opening design…'}
      </div>
    );
  }

  return (
    <div className="studio-container">
      {!store.projectConfig && !projectId && <ProjectSetupWizard />}
      
      {store.projectConfig && showLocationSelector && (
        <LocationSelector
          onClose={() => setShowLocationSelector(false)}
          onLocationSelect={handleLocationSelect}
        />
      )}
      
      {/* Developer Diagnostic Tooltip */}
      {store.diagnosticPoint && <SolarDebugPanel />}
      
      <TopBar onOpenLocationSelector={() => setShowLocationSelector(true)} />
      <div className="studio-body">
        <LeftToolbar />
        <TextFormatToolbar />

        <div className="studio-canvas-area">
          {store.viewMode === '2d' && <DesignCanvas />}

          {store.viewMode === '3d' && (
            <Suspense fallback={
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
                <div style={{ color: '#64748b', fontSize: 14 }}>Loading 3D View...</div>
              </div>
            }>
              <ThreeJSView />
            </Suspense>
          )}

          {store.viewMode === 'sld' && <SLDView />}
        </div>

        <RightPanel />
      </div>
    </div>
  );
}
