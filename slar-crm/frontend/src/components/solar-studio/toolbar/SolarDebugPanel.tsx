import { useStudioStore } from '../hooks/useStudioStore';
import React, { useMemo } from 'react';

export default function SolarDebugPanel() {
  const store = useStudioStore();
  const pt = store.diagnosticPoint;

  const pointData = useMemo(() => {
    if (!pt) return null;
    
    const lat = store.locationData?.lat || 28.6139;
    const lng = store.locationData?.lng || 77.2090;
    
    // Find closest grid point in roof heatmap
    const heatmaps = store.roofHeatmaps?.[pt.roofId];
    let closestGridData: any = null;
    let minDiff = Infinity;
    
    if (heatmaps) {
      Object.values(heatmaps).forEach((data: any) => {
        // Simple distance 
        const dx = data.x - pt.x;
        const dy = data.y - pt.z; // Z in 3D is Y in 2D
        const dist = Math.sqrt(dx*dx + dy*dy);
        if (dist < minDiff) {
          minDiff = dist;
          closestGridData = data;
        }
      });
    }

    const roof = store.roofs.find(r => r.id === pt.roofId);
    
    return {
      lat, 
      lng,
      x: pt.x.toFixed(2),
      z: pt.z.toFixed(2),
      roofTilt: roof?.tilt || 0,
      roofAzimuth: roof?.azimuth || 180,
      solarAccess: closestGridData ? (closestGridData.solarAccess * 100).toFixed(1) + '%' : 'N/A',
      relIrradiance: closestGridData ? closestGridData.relativeIrradiance.toFixed(1) + '%' : 'N/A',
      sunAz: store.sunSimulation.sunAzimuth.toFixed(1),
      sunEl: store.sunSimulation.sunElevation.toFixed(1),
      distM: minDiff < Infinity ? minDiff.toFixed(2) : 'N/A',
      hasRun: !!store.solarAccessRun
    };
  }, [pt, store.roofHeatmaps, store.locationData, store.roofs, store.sunSimulation, store.solarAccessRun]);

  if (!pt || !pointData) return null;

  return (
    <div style={{
      position: 'absolute',
      right: 20,
      bottom: 20,
      width: 250,
      background: 'rgba(15, 23, 42, 0.9)',
      border: '1px solid #334155',
      borderRadius: 8,
      padding: 12,
      color: '#f8fafc',
      fontFamily: 'monospace',
      fontSize: 12,
      zIndex: 1000,
      pointerEvents: 'none', // pass clicks through
      backdropFilter: 'blur(8px)'
    }}>
      <div style={{ fontWeight: 'bold', borderBottom: '1px solid #334155', paddingBottom: 6, marginBottom: 6, color: '#3b82f6' }}>
        Solar Diagnostic Panel
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 8px' }}>
        <span style={{ color: '#94a3b8' }}>Lat/Lng:</span>
        <span>{pointData.lat.toFixed(4)}, {pointData.lng.toFixed(4)}</span>
        
        <span style={{ color: '#94a3b8' }}>Coord (X,Z):</span>
        <span>{pointData.x}, {pointData.z}</span>
        
        <span style={{ color: '#94a3b8' }}>Roof Tilt/Az:</span>
        <span>{pointData.roofTilt}°, {pointData.roofAzimuth}°</span>
        
        <div style={{ gridColumn: '1 / -1', borderBottom: '1px solid #334155', margin: '4px 0' }} />
        
        {pointData.hasRun ? (
          <>
            <span style={{ color: '#94a3b8' }}>Solar Access:</span>
            <span style={{ color: '#fbbf24' }}>{pointData.solarAccess}</span>
            
            <span style={{ color: '#94a3b8' }}>Rel Irradiance:</span>
            <span style={{ color: '#f87171' }}>{pointData.relIrradiance}</span>
          </>
        ) : (
          <span style={{ gridColumn: '1 / -1', color: '#fbbf24', fontStyle: 'italic', textAlign: 'center' }}>
            Click ' Solar Access' to calculate
          </span>
        )}
        
        <div style={{ gridColumn: '1 / -1', borderBottom: '1px solid #334155', margin: '4px 0' }} />
        
        <span style={{ color: '#94a3b8' }}>Sun Az/El:</span>
        <span>{pointData.sunAz}°, {pointData.sunEl}°</span>
        
        <span style={{ color: '#94a3b8' }}>Nearest Grid:</span>
        <span>{pointData.distM}m</span>
      </div>
    </div>
  );
}
