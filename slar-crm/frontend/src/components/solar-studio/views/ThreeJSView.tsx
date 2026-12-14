// =============================================================================
// 3D View — Three.js Scene for the Design Studio
// =============================================================================

import { useMemo, useState, Suspense, useRef, useEffect } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera, Sky, Environment, Text as DreiText, Line as DreiLine } from '@react-three/drei';
import * as THREE from 'three';
import earcut from 'earcut';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { useDesignStore, MODULE_DATABASE } from '../store/designStore';

// Apply BVH globally to Three.js
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree as any;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree as any;
THREE.Mesh.prototype.raycast = acceleratedRaycast as any;
import { irradianceAccessColor, solarAccessColor } from '../engine/SolarAccessEngine';
import { generateMonthlySunPaths } from '../engine/SunPathEngine';
import { generateStructure, resolveMountingConfig } from '../engine/MountingStructureEngine';
import type { StructuralMember, StructuralMaterial, StructuralAssembly, DesignSubArray } from '../store/types';
import { pointInPolygon, getMercatorMetersPerPixel } from '../utils/geometry';

function Ground3D({ lat, lng, imageUrl }: { lat: number; lng: number; imageUrl?: string }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const store = useDesignStore();
  const { elevationMarkers, pxPerMeter } = store;
  const geometryRef = useRef<THREE.PlaneGeometry>(null);

  useEffect(() => {
    if (imageUrl) {
      new THREE.TextureLoader().load(imageUrl, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        setTexture(tex);
      });
      return;
    }
    if (!lat || !lng) return;
    const GMAPS_KEY = 'AIzaSyBg6TPDmHduPZdZmLWoFym6VUwUsvV-i8I';
    const url = `/api/staticmap?center=${lat},${lng}&zoom=19&size=640x640&scale=2&maptype=satellite&key=${GMAPS_KEY}`;
    
    new THREE.TextureLoader().load(url, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      setTexture(tex);
    });
  }, [lat, lng, imageUrl]);

  // Apply elevation displacement
  useEffect(() => {
    if (!geometryRef.current || elevationMarkers.length === 0) return;
    const pos = geometryRef.current.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i); // Y in plane maps to World Z when rotated -PI/2
      let zM = 0;
      let num = 0;
      let den = 0;
      for (const em of elevationMarkers) {
        const emWorldX = em.x / pxPerMeter;
        const emWorldZ = em.y / pxPerMeter;
        const dx = x - emWorldX;
        const dy = y - emWorldZ;
        const dist = Math.sqrt(dx*dx + dy*dy);
        if (dist < 0.1) { zM = em.elevationM ?? em.elevation ?? 0; num = 0; den = 0; break; }
        const w = 1 / (dist * dist);
        num += (em.elevationM ?? em.elevation ?? 0) * w;
        den += w;
      }
      if (den > 0) zM = num / den;
      pos.setZ(i, zM);
    }
    pos.needsUpdate = true;
    geometryRef.current.computeVertexNormals();
  }, [elevationMarkers, pxPerMeter]);

  const metersPerPixel = getMercatorMetersPerPixel(lat, 19);
  const sizeM = 640 * metersPerPixel;
  const finalSize = lat ? sizeM : 200;

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.1, 0]} receiveShadow>
        <planeGeometry ref={geometryRef} args={[finalSize, finalSize, 64, 64]} />
        {texture ? (
          <meshStandardMaterial map={texture} roughness={1} metalness={0} />
        ) : (
          <meshStandardMaterial color="#6b7280" roughness={1} />
        )}
      </mesh>
      <gridHelper args={[200, 200, '#4b5563', '#9ca3af']} position={[0, -0.15, 0]} />
    </group>
  );
}

export default function ThreeJSView() {
  const store = useDesignStore();
  const [hour, setHour] = useState(12);
  const controlsRef = useRef<any>(null);

  const handleRecenter = () => {
    if (controlsRef.current) {
      // Reset camera position and controls
      controlsRef.current.reset();
    }
  };

  // Calculate irradiance based on time of day (simplified)
  const getIrradianceColor = (baseColor: string, hour: number) => {
    if (!store.irradianceMap.enabled && !store.showIrradianceMap) return baseColor;
    
    // Peak irradiance at noon, lower at morning/evening
    const peakHour = 12;
    const hourDiff = Math.abs(hour - peakHour);
    const irradianceFactor = Math.max(0, 1 - (hourDiff / 6)); // 0 to 1
    
    // Color gradient from blue (low) to yellow (medium) to red (high)
    if (irradianceFactor > 0.7) return '#ef4444'; // High - red
    if (irradianceFactor > 0.4) return '#f59e0b'; // Medium - orange
    return '#3b82f6'; // Low - blue
  };

  return (
    <div className="studio-canvas-area">
      {/* Time slider */}
      <div style={{
        position: 'absolute', bottom: 24, left: '50%', transform: 'translateX(-50%)',
        background: '#1a1d27ee', borderRadius: 12, padding: '8px 20px', zIndex: 20,
        display: 'flex', alignItems: 'center', gap: 12,
        border: '1px solid #2a2d3a', color: '#94a3b8', fontSize: 12,
      }}>
        <span>6 AM</span>
        <input type="range" min={6} max={18} step={0.5} value={hour}
          onChange={e => setHour(Number(e.target.value))}
          style={{ width: 200, accentColor: '#f59e0b' }} />
        <span>6 PM</span>
        <span style={{ color: '#f59e0b', fontWeight: 600 }}>
          {hour < 12 ? `${hour} AM` : hour === 12 ? '12 PM' : `${hour - 12} PM`}
        </span>
      </div>

      {/* Recenter button */}
      <button
        onClick={handleRecenter}
        style={{
          position: 'absolute',
          bottom: 24,
          right: 24,
          background: '#1a1d27ee',
          border: '1px solid #2a2d3a',
          borderRadius: 8,
          padding: '10px 20px',
          color: '#94a3b8',
          fontSize: 13,
          fontWeight: 500,
          cursor: 'pointer',
          zIndex: 20,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          transition: 'all 0.2s',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = '#2a2d3aee';
          e.currentTarget.style.color = '#f59e0b';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = '#1a1d27ee';
          e.currentTarget.style.color = '#94a3b8';
        }}
        title="Reset camera to default position"
      >
        <span style={{ fontSize: 16 }}>⟲</span>
        Recenter
      </button>

      {/* Irradiance Map Legend */}
      {(store.irradianceMap.enabled || store.showIrradianceMap) && (
        <div style={{
          position: 'absolute',
          top: 24,
          right: 24,
          background: '#1a1d27ee',
          border: '1px solid #2a2d3a',
          borderRadius: 8,
          padding: '12px 16px',
          zIndex: 20,
          color: '#94a3b8',
          fontSize: 12,
        }}>
          <div style={{ fontWeight: 600, marginBottom: 8, color: '#f59e0b' }}>
             Irradiance Map
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 16, height: 16, background: '#ef4444', borderRadius: 3 }} />
              <span>High (700-1000 W/m²)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 16, height: 16, background: '#f59e0b', borderRadius: 3 }} />
              <span>Medium (400-700 W/m²)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 16, height: 16, background: '#3b82f6', borderRadius: 3 }} />
              <span>Low (0-400 W/m²)</span>
            </div>
          </div>
        </div>
      )}

      <Canvas shadows dpr={[1, 2]}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}>
        <Suspense fallback={null}>
          <Environment preset="city" />
          <Sky sunPosition={[-1, 0, 1]} inclination={0.2} azimuth={0.25} />
          <PerspectiveCamera makeDefault fov={45} position={[20, 25, 30]} />
          <OrbitControls 
            ref={controlsRef}
            enablePan 
            enableZoom 
            enableRotate
            enableDamping
            dampingFactor={0.1}
            panSpeed={2.0}
            rotateSpeed={1.0}
            zoomSpeed={1.5}
            maxPolarAngle={Math.PI / 2 - 0.05} 
            minDistance={3} 
            maxDistance={300}
            mouseButtons={{
              LEFT: THREE.MOUSE.ROTATE,
              MIDDLE: THREE.MOUSE.DOLLY,
              RIGHT: THREE.MOUSE.PAN
            }}
            touches={{
              ONE: THREE.TOUCH.ROTATE,
              TWO: THREE.TOUCH.DOLLY_PAN
            }}
          />
          <ambientLight intensity={0.4} />
          <directionalLight
            position={[30, 40, 20]}
            castShadow
            intensity={2}
            shadow-mapSize={[2048, 2048]}
          />

          {/* Ground */}
          <Suspense fallback={null}>
            <Ground3D lat={store.locationData?.lat || 28.6} lng={store.locationData?.lng || 77.2} imageUrl={store.locationData?.imageUrl} />
          </Suspense>

          {/* Sun Paths */}
          {store.sunSimulation?.enabled && <SunPaths3D store={store} />}

          {/* Roofs */}
          {store.roofs.map(roof => <Roof3D key={roof.id} roof={roof} pxPerMeter={store.pxPerMeter} hour={hour} getIrradianceColor={getIrradianceColor} />)}

          {/* Modules */}
          {store.subArrays.map(sa => <StructureSystem3D key={sa.id} sa={sa} store={store} hour={hour} getIrradianceColor={getIrradianceColor} />)}

          {/* Obstructions */}
          {store.obstructions.map(obs => <Obstruction3D key={obs.id} obs={obs} pxPerMeter={store.pxPerMeter} store={store} />)}

          {/* Inverters */}
          {store.inverters.map(inv => (
            <Inverter3D key={inv.id} inv={inv} store={store} />
          ))}

          {/* Strings */}
          {store.layers.stringing && store.inverters.map(inv =>
            inv.strings.map((str, si) => {
              const points: THREE.Vector3[] = [];
              for (const modId of str.moduleIds) {
                for (const sa of store.subArrays) {
                  const mod = sa.modules.find(m => m.id === modId);
                  if (mod) {
                    const roof = store.roofs.find((r: any) => r.id === sa.roofId);
                    const surfaceHeight = roof ? (roof.baseHeight || 0) + (roof.height || 3) + 0.25 : 0.3;
                    points.push(new THREE.Vector3(mod.x / store.pxPerMeter, surfaceHeight, mod.y / store.pxPerMeter));
                  }
                }
              }
              const invRoof = store.roofs.find((r: any) => pointInPolygon({ x: inv.x, y: inv.y }, r.vertices));
              const invSurfaceHeight = invRoof ? (invRoof.baseHeight || 0) + (invRoof.height || 3) + 0.2 : 0;
              points.push(new THREE.Vector3(inv.x / store.pxPerMeter, invSurfaceHeight, inv.y / store.pxPerMeter));
              
              if (points.length < 2) return null;
              return (
                <DreiLine
                  key={`${inv.id}-s${si}`}
                  points={points}
                  color="#22c55e"
                  lineWidth={2}
                />
              );
            })
          )}

          {/* Text blocks */}
          {store.textBlocks.map(tb => (
            <TextBlock3D key={tb.id} tb={tb} store={store} />
          ))}

          {/* Camera collision prevention */}
          <CameraCollider store={store} controlsRef={controlsRef} />
        </Suspense>
      </Canvas>
    </div>
  );
}

// ─── Camera Collider ─────────────────────────────────────────────────────────

function CameraCollider({ store, controlsRef }: { store: any; controlsRef: React.RefObject<any> }) {
  useFrame(() => {
    if (!controlsRef.current) return;
    
    // Determine the minimum allowed height for the camera target based on roofs
    let minTargetHeight = 0;
    const tx = controlsRef.current.target.x * store.pxPerMeter;
    const tz = controlsRef.current.target.z * store.pxPerMeter;
    
    for (const roof of store.roofs) {
      if (pointInPolygon({ x: tx, y: tz }, roof.vertices)) {
        const buildingHeight = roof.height || 3;
        const roofSurfaceHeight = (roof.baseHeight || 0) + buildingHeight + (roof.parapetHeight || 0);
        if (roofSurfaceHeight > minTargetHeight) {
          minTargetHeight = roofSurfaceHeight;
        }
      }
    }
    
    // Clamp the target to stay above the roof surface
    if (controlsRef.current.target.y < minTargetHeight) {
      controlsRef.current.target.y = minTargetHeight;
    }
  });
  return null;
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function SunPaths3D({ store }: { store: any }) {
  const paths = useMemo(() => {
    const lat = store.locationData?.lat || 28.6;
    const lng = store.locationData?.lng || 77.2;
    return generateMonthlySunPaths(lat, lng);
  }, [store.locationData]);

  // Extract Summer (June - index 5), Winter (Dec - index 11), Equinox (March - index 2)
  const renderPaths = [
    { name: 'Summer Solstice', data: paths[5], color: '#ef4444' }, // Red
    { name: 'Equinox', data: paths[2], color: '#facc15' }, // Yellow
    { name: 'Winter Solstice', data: paths[11], color: '#3b82f6' } // Blue
  ];

  const skyDomeRadius = 80;

  return (
    <group>
      {renderPaths.map(p => {
        if (!p.data) return null;
        const points = p.data.hours.map(h => 
          new THREE.Vector3(
            h.vector.x * skyDomeRadius,
            h.vector.y * skyDomeRadius,
            h.vector.z * skyDomeRadius
          )
        );
        
        if (points.length < 2) return null;
        
        return (
          <group key={p.name}>
            <DreiLine points={points} color={p.color} lineWidth={2} opacity={0.6} transparent />
            {/* Draw little sun sphere at solar noon */}
            {p.data.hours.length > 0 && (
              <mesh position={points[Math.floor(points.length / 2)]}>
                <sphereGeometry args={[1.5, 16, 16]} />
                <meshBasicMaterial color={p.color} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}

function Roof3D({ roof, pxPerMeter, hour, getIrradianceColor }: { roof: any; pxPerMeter: number; hour: number; getIrradianceColor: (color: string, hour: number) => string }) {
  const { shape, center } = useMemo(() => {
    if (!roof.vertices || roof.vertices.length < 3) return { shape: null, center: { x: 0, y: 0 } };
    
    // Convert vertices to meters
    const pts = roof.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
    
    // Calculate centroid
    const centerX = pts.reduce((sum: number, p: any) => sum + p.x, 0) / pts.length;
    const centerY = pts.reduce((sum: number, p: any) => sum + p.y, 0) / pts.length;
    
    // Create shape relative to centroid (so shape is centered at origin)
    const s = new THREE.Shape();
    s.moveTo(pts[0].x - centerX, pts[0].y - centerY);
    for (let i = 1; i < pts.length; i++) {
      s.lineTo(pts[i].x - centerX, pts[i].y - centerY);
    }
    s.closePath();
    
    return { shape: s, center: { x: centerX, y: centerY } };
  }, [roof.vertices, pxPerMeter]);

  if (!shape) return null;

  const store = useDesignStore();
  const isSelected = store.selectedIds.includes(roof.id);
  
  // Use the roof's color from the store, with irradiance overlay
  const baseRoofColor = roof.color || '#3b82f6';
  const roofColor = getIrradianceColor(baseRoofColor, hour);
  const buildingHeight = roof.height || 3; // Building wall height in meters
  const roofThickness = 0.2; // Roof slab thickness
  const baseHeight = roof.baseHeight || 0;

  // Create custom extruded geometry using earcut
  const createExtrusion = (depth: number) => {
    if (!roof.vertices || roof.vertices.length < 3) return { geo: new THREE.BufferGeometry(), bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 1, height: 1 } };
    const pts = roof.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
    const centerX = pts.reduce((sum: number, p: any) => sum + p.x, 0) / pts.length;
    const centerY = pts.reduce((sum: number, p: any) => sum + p.y, 0) / pts.length;
    const localPts = pts.map((p: any) => ({ x: p.x - centerX, y: p.y - centerY }));
    
    const data: number[] = [];
    localPts.forEach((p: any) => { data.push(p.x, p.y); });
    
    const triangles = earcut(data);
    const vertices: number[] = [];
    const indices: number[] = [];
    
    // Base vertices (Y=0)
    for(let i=0; i<localPts.length; i++) vertices.push(localPts[i].x, 0, localPts[i].y);
    // Top vertices (Y=depth)
    for(let i=0; i<localPts.length; i++) vertices.push(localPts[i].x, depth, localPts[i].y);
    
    const topOffset = localPts.length;
    
    // Top face (reverse earcut winding to face +Y)
    for(let i=0; i<triangles.length; i+=3) {
      indices.push(triangles[i+2] + topOffset, triangles[i+1] + topOffset, triangles[i] + topOffset);
    }
    // Bottom face (faces -Y)
    for(let i=0; i<triangles.length; i+=3) {
      indices.push(triangles[i], triangles[i+1], triangles[i+2]);
    }
    // Walls
    for(let i=0; i<localPts.length; i++) {
      const next = (i + 1) % localPts.length;
      indices.push(i, i + topOffset, next);
      indices.push(next, i + topOffset, next + topOffset);
    }

    // Generate UVs
    const minX = Math.min(...localPts.map((p: any) => p.x));
    const maxX = Math.max(...localPts.map((p: any) => p.x));
    const minY = Math.min(...localPts.map((p: any) => p.y));
    const maxY = Math.max(...localPts.map((p: any) => p.y));
    const width = maxX - minX || 1;
    const height = maxY - minY || 1;
    
    const uvs: number[] = [];
    // Base vertices UVs (not mapped)
    for(let i=0; i<localPts.length; i++) uvs.push(0, 0);
    // Top vertices UVs (mapped 0-1)
    for(let i=0; i<localPts.length; i++) {
      uvs.push((localPts[i].x - minX) / width, (localPts[i].y - minY) / height);
    }
    
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return { geo, bounds: { minX, maxX, minY, maxY, width, height } };
  };

  // Create building walls (extruded from ground to roof level)
  const wallData = useMemo(() => createExtrusion(buildingHeight), [roof.vertices, pxPerMeter, buildingHeight]);

  // Create roof slab (using earcut for stable triangulation)
  const roofData = useMemo(() => createExtrusion(roofThickness), [roof.vertices, pxPerMeter, roofThickness]);

  // Generate Heatmap Texture
  const heatmapTexture = useMemo(() => {
    const heatmapData = store.roofHeatmaps?.[roof.id];
    if (!heatmapData || !store.solarAccessRun) return null;

    const { minX, minY, width, height } = roofData.bounds;
    const res = 4; // 4 pixels per meter (0.25m resolution)
    
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(width * res));
    canvas.height = Math.max(1, Math.ceil(height * res));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Fill base transparent/gray
    ctx.fillStyle = 'rgba(100, 116, 139, 0.5)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const getColor = (val: number) => {
      if (val < 40) return 'rgba(239, 68, 68, 0.8)'; // Red
      if (val < 60) return 'rgba(249, 115, 22, 0.8)'; // Orange
      if (val < 80) return 'rgba(250, 204, 21, 0.8)'; // Yellow
      if (val < 90) return 'rgba(132, 204, 22, 0.8)'; // Light Green
      return 'rgba(21, 128, 61, 0.8)'; // Dark Green
    };

    Object.values(heatmapData).forEach((data: any) => {
      // Map world coords back to local coords, then to UV pixel space
      const localX = data.x - center.x;
      const localY = data.y - center.y;
      const px = Math.floor(((localX - minX) / width) * canvas.width);
      const py = Math.floor(((localY - minY) / height) * canvas.height);
      
      ctx.fillStyle = getColor(data.relativeIrradiance);
      // Draw a block covering the cell size
      const cellSizePx = Math.ceil((0.5 / width) * canvas.width); // Assume max size is 0.5m grid
      ctx.fillRect(px, py, cellSizePx, cellSizePx);
    });

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    // Flip Y to match Three.js UV orientation
    tex.flipY = false;
    return tex;
  }, [store.roofHeatmaps, roof.id, store.solarAccessRun, roofData.bounds, center]);

  return (
    <group position={[center.x, 0, center.y]}>
      {/* Building walls */}
      <group position={[0, baseHeight, 0]}>
        <mesh 
          geometry={wallData.geo} 
          castShadow 
          receiveShadow
          onClick={(e) => { 
            e.stopPropagation(); 
            store.selectObjects([roof.id], 'roof'); 
          }}
        >
          <meshStandardMaterial 
            color="#e5e7eb"
            roughness={0.9}
            metalness={0.0}
            side={THREE.DoubleSide}
          />
        </mesh>
        
        {/* Wall edges */}
        <lineSegments geometry={new THREE.EdgesGeometry(wallData.geo)}>
          <lineBasicMaterial color="#94a3b8" />
        </lineSegments>
      </group>

      {/* Roof surface - positioned on top of walls */}
      <group position={[0, baseHeight + buildingHeight, 0]}>
        <mesh 
          geometry={roofData.geo} 
          castShadow 
          receiveShadow
          onClick={(e) => { 
            e.stopPropagation(); 
            store.selectObjects([roof.id], 'roof'); 
            
            // Set diagnostic point
            if (e.point) {
              store.setDiagnosticPoint({ x: e.point.x, y: e.point.y, z: e.point.z, roofId: roof.id });
            }
          }}
        >
          <meshStandardMaterial 
            color={heatmapTexture ? '#ffffff' : (isSelected ? '#fbbf24' : roofColor)} 
            map={heatmapTexture || undefined}
            roughness={0.6}
            metalness={0.2}
            side={THREE.DoubleSide}
          />
        </mesh>
        
        {/* Roof edge lines */}
        <lineSegments geometry={new THREE.EdgesGeometry(roofData.geo)}>
          <lineBasicMaterial color={isSelected ? '#fbbf24' : '#1e293b'} />
        </lineSegments>
      </group>

      {/* Parapet walls (if any) */}
      {(roof.parapetHeight || 0) > 0 && (
        <group position={[0, baseHeight + buildingHeight + roofThickness, 0]}>
          {roof.vertices.map((v1: any, i: number) => {
            const v2 = roof.vertices[(i + 1) % roof.vertices.length];
            const p1 = new THREE.Vector3(v1.x / pxPerMeter - center.x, 0, v1.y / pxPerMeter - center.y);
            const p2 = new THREE.Vector3(v2.x / pxPerMeter - center.x, 0, v2.y / pxPerMeter - center.y);
            
            const dir = p2.clone().sub(p1);
            const len = dir.length();
            const mid = p1.clone().add(p2).multiplyScalar(0.5);
            
            const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.clone().normalize());
            const euler = new THREE.Euler().setFromQuaternion(quaternion);

            // 0.2m parapet thickness. length + thickness helps close corner gaps
            const parapetHeight = roof.parapetHeight;
            const parapetThickness = 0.2; 
            const copingThickness = 0.05;
            const copingWidth = parapetThickness + 0.1;

            return (
              <group key={`parapet-${i}`} position={[mid.x, 0, mid.z]} rotation={euler}>
                {/* Main Wall */}
                <mesh position={[0, parapetHeight / 2, 0]} castShadow receiveShadow>
                  <boxGeometry args={[len + parapetThickness, parapetHeight, parapetThickness]} />
                  <meshStandardMaterial color="#f1f5f9" roughness={0.9} />
                </mesh>
                {/* Coping Cap */}
                <mesh position={[0, parapetHeight + copingThickness / 2, 0]} castShadow receiveShadow>
                  <boxGeometry args={[len + copingWidth, copingThickness, copingWidth]} />
                  <meshStandardMaterial color="#94a3b8" roughness={0.7} />
                </mesh>
              </group>
            );
          })}
        </group>
      )}
    </group>
  );
}

function StructureSystem3D({ sa, store, hour, getIrradianceColor }: { sa: DesignSubArray; store: any; hour: number; getIrradianceColor: (color: string, hour: number) => string }) {
  const spec = MODULE_DATABASE.find((m: any) => m.id === sa.moduleSpecId);
  if (!spec) return null;

  let pw = spec.widthMm / 1000;
  let ph = spec.lengthMm / 1000;
  if (sa.orientation === 'landscape') [pw, ph] = [ph, pw];

  // Find the roof this subarray belongs to
  const roof = store.roofs.find((r: any) => r.id === sa.roofId);
  if (!roof) return null;
  
  const roofHeight = (roof.baseHeight || 0) + (roof.height || 3) + 0.2;
  const mountingConfig = resolveMountingConfig(sa);

  // Convert tilt and azimuth to radians
  const tiltRad = (mountingConfig.tilt || 0) * Math.PI / 180;
  const azimuthRad = (mountingConfig.azimuth || 180) * Math.PI / 180;
  const panelTiltRad = mountingConfig.structureType === 'sat_single_axis' || mountingConfig.structureType === 'east_west' ? 0 : tiltRad;

  const panelGeo = useMemo(() => {
    const panel = new THREE.BoxGeometry(pw, 0.04, ph);
    panel.rotateX(-panelTiltRad);
    return panel;
  }, [pw, ph, panelTiltRad]);

  const assembly: StructuralAssembly = useMemo(() => generateStructure({
    subArray: sa,
    moduleSpec: spec,
    pxPerMeter: store.pxPerMeter,
    baseElevationM: roofHeight,
  }), [sa, spec, store.pxPerMeter, roofHeight]);

  const panelRef = useRef<THREE.InstancedMesh>(null);
  const panelSeats = useMemo(() => buildPanelSeatMap(sa, store.pxPerMeter, ph, roofHeight, mountingConfig.groundClearanceM, tiltRad, mountingConfig.railSectionH / 1000, mountingConfig.structureType), [sa, store.pxPerMeter, ph, roofHeight, mountingConfig.groundClearanceM, mountingConfig.railSectionH, mountingConfig.structureType, tiltRad]);
  const eastWestTilts = useMemo(() => buildEastWestPanelTiltMap(sa, store.pxPerMeter, tiltRad), [sa, store.pxPerMeter, tiltRad]);

  // Update instance matrices and colors
  useEffect(() => {
    if (!panelRef.current || !sa.modules) return;
    
    const dummy = new THREE.Object3D();
    const colorObj = new THREE.Color();
    
    sa.modules.forEach((mod: any, i: number) => {
      const seatY = panelSeats.get(mod.id) ?? roofHeight + mountingConfig.groundClearanceM + 0.08;
      dummy.position.set(mod.x / store.pxPerMeter, seatY, mod.y / store.pxPerMeter);
      dummy.rotation.set(eastWestTilts.get(mod.id) ?? 0, azimuthRad - Math.PI, 0);
      dummy.updateMatrix();
      
      panelRef.current!.setMatrixAt(i, dummy.matrix);
      
      // Determine color
      const saPct = store.solarAccess[mod.id];
      let colorStr = '#2563eb';
      if (store.irradianceMap.enabled && saPct !== undefined) {
        colorStr = irradianceAccessColor(saPct);
      } else if (store.solarAccessRun && saPct !== undefined) {
        colorStr = solarAccessColor(saPct);
      } else if (store.irradianceMap.enabled || store.showIrradianceMap) {
        colorStr = getIrradianceColor('#2563eb', hour);
      }
      
      colorObj.set(colorStr);
      panelRef.current!.setColorAt(i, colorObj);
    });
    
    panelRef.current.instanceMatrix.needsUpdate = true;
    if (panelRef.current.instanceColor) panelRef.current.instanceColor.needsUpdate = true;
  }, [sa.modules, roofHeight, azimuthRad, store.pxPerMeter, store.solarAccess, store.solarAccessRun, store.showIrradianceMap, store.irradianceMap.enabled, getIrradianceColor, hour, panelSeats, eastWestTilts, mountingConfig.groundClearanceM]);

  return (
    <group>
      <instancedMesh ref={panelRef} args={[panelGeo, undefined, sa.modules.length]} castShadow receiveShadow>
        <meshPhysicalMaterial 
          metalness={0.7} 
          roughness={0.15} 
          clearcoat={1}
          clearcoatRoughness={0.1}
        />
      </instancedMesh>
      <StructureMemberInstances assembly={assembly} structureType={mountingConfig.structureType} />
      {assembly.foundations.map((foundation, index) => (
        <Foundation3D key={`${sa.id}-foundation-${index}`} foundation={foundation} />
      ))}
    </group>
  );
}

function StructureMemberInstances({ assembly, structureType }: { assembly: StructuralAssembly; structureType?: string }) {
  const staticMembers = assembly.members.filter(m => !(structureType === 'sat_single_axis' && ['torque_tube', 'bearing', 'drive_unit'].includes(m.type)));
  const trackerMembers = assembly.members.filter(m => structureType === 'sat_single_axis' && ['torque_tube', 'bearing', 'drive_unit'].includes(m.type));

  return (
    <>
      <MemberBatch members={staticMembers} />
      {trackerMembers.length > 0 && (
        <TrackerRotatingGroup members={trackerMembers} />
      )}
    </>
  );
}

function buildPanelSeatMap(
  subArray: DesignSubArray,
  pxPerMeter: number,
  moduleHeightM: number,
  roofHeight: number,
  groundClearanceM: number,
  tiltRad: number,
  railHeightM: number,
  structureType: string,
): Map<string, number> {
  const seats = new Map<string, number>();
  const grouped = new Map<string, DesignSubArray['modules']>();

  for (const module of subArray.modules) {
    const tableR = Math.floor(module.row / Math.max(subArray.tableRows, 1));
    const tableC = Math.floor(module.col / Math.max(subArray.tableCols, 1));
    const key = `${tableR}:${tableC}`;
    grouped.set(key, [...(grouped.get(key) || []), module]);
  }

  const azimuthRad = (subArray.azimuth - 180) * (Math.PI / 180);
  const cosA = Math.cos(-azimuthRad);
  const sinA = Math.sin(-azimuthRad);

  for (const modules of grouped.values()) {
    // Calculate table center in world coordinates
    const worldXs = modules.map(m => m.x / pxPerMeter);
    const worldZs = modules.map(m => m.y / pxPerMeter);
    const cx = (Math.min(...worldXs) + Math.max(...worldXs)) / 2;
    const cz = (Math.min(...worldZs) + Math.max(...worldZs)) / 2;

    // Convert modules to local coordinates
    const localZs = modules.map(m => {
      const dx = m.x / pxPerMeter - cx;
      const dz = m.y / pxPerMeter - cz;
      return dx * sinA + dz * cosA;
    });

    const minLocalZ = Math.min(...localZs);
    const maxLocalZ = Math.max(...localZs);
    const tableHeight = Math.max(moduleHeightM, maxLocalZ - minLocalZ + moduleHeightM);

    const railTopOffset = railHeightM / 2 + 0.035;
    const trackerSeatY = roofHeight + groundClearanceM + 0.35 + railHeightM * 1.25 + 0.035;
    const eastWestRidgeY = roofHeight + groundClearanceM + 0.35;

    modules.forEach((module, i) => {
      if (structureType === 'sat_single_axis') {
        seats.set(module.id, trackerSeatY);
        return;
      }

      const localZ = localZs[i];

      if (structureType === 'ballasted_roof') {
        // Ballasted modules are tilted like elevated roof
        const supportPlaneY = roofHeight + groundClearanceM + (localZ + tableHeight / 2) * Math.sin(tiltRad);
        seats.set(module.id, supportPlaneY + railTopOffset);
        return;
      }

      if (structureType === 'east_west') {
        seats.set(module.id, eastWestRidgeY - Math.abs(localZ) * Math.sin(tiltRad) + railTopOffset);
        return;
      }

      const supportPlaneY = roofHeight + groundClearanceM + (localZ + tableHeight / 2) * Math.sin(tiltRad);
      seats.set(module.id, supportPlaneY + railTopOffset);
    });
  }

  return seats;
}

function buildEastWestPanelTiltMap(subArray: DesignSubArray, pxPerMeter: number, tiltRad: number): Map<string, number> {
  const tilts = new Map<string, number>();
  if (resolveMountingConfig(subArray).structureType !== 'east_west') return tilts;

  const grouped = new Map<string, DesignSubArray['modules']>();
  for (const module of subArray.modules) {
    const tableR = Math.floor(module.row / Math.max(subArray.tableRows, 1));
    const tableC = Math.floor(module.col / Math.max(subArray.tableCols, 1));
    const key = `${tableR}:${tableC}`;
    grouped.set(key, [...(grouped.get(key) || []), module]);
  }

  const azimuthRad = (subArray.azimuth - 180) * (Math.PI / 180);
  const cosA = Math.cos(-azimuthRad);
  const sinA = Math.sin(-azimuthRad);

  for (const modules of grouped.values()) {
    const worldXs = modules.map(m => m.x / pxPerMeter);
    const worldZs = modules.map(m => m.y / pxPerMeter);
    const cx = (Math.min(...worldXs) + Math.max(...worldXs)) / 2;
    const cz = (Math.min(...worldZs) + Math.max(...worldZs)) / 2;

    for (const module of modules) {
      const dx = module.x / pxPerMeter - cx;
      const dz = module.y / pxPerMeter - cz;
      const localZ = dx * sinA + dz * cosA;
      tilts.set(module.id, localZ < 0 ? -tiltRad : tiltRad);
    }
  }

  return tilts;
}

function TrackerRotatingGroup({ members }: { members: StructuralMember[] }) {
  const groupRef = useRef<THREE.Group>(null);
  const hour = useDesignStore(s => s.sunSimulation.hour);

  useFrame(() => {
    if (!groupRef.current) return;
    const rotationDeg = THREE.MathUtils.clamp((hour - 12) * 7.5, -45, 45);
    groupRef.current.rotation.x = THREE.MathUtils.degToRad(rotationDeg);
  });

  const center = useMemo(() => {
    const tube = members.find(m => m.type === 'torque_tube') || members[0];
    return tube
      ? new THREE.Vector3((tube.start[0] + tube.end[0]) / 2, (tube.start[1] + tube.end[1]) / 2, (tube.start[2] + tube.end[2]) / 2)
      : new THREE.Vector3();
  }, [members]);

  const localMembers = useMemo(() => members.map(m => ({
    ...m,
    start: [m.start[0] - center.x, m.start[1] - center.y, m.start[2] - center.z] as [number, number, number],
    end: [m.end[0] - center.x, m.end[1] - center.y, m.end[2] - center.z] as [number, number, number],
  })), [members, center]);

  return (
    <group ref={groupRef} position={center}>
      <MemberBatch members={localMembers} />
    </group>
  );
}

function MemberBatch({ members }: { members: StructuralMember[] }) {
  const grouped = useMemo(() => {
    const map = new Map<string, StructuralMember[]>();
    for (const member of members) {
      const key = `${member.type}:${member.material}:${memberProfile(member.type)}`;
      map.set(key, [...(map.get(key) || []), member]);
    }
    return Array.from(map.entries());
  }, [members]);

  return (
    <>
      {grouped.map(([key, batch]) => (
        <InstancedMemberGroup key={key} members={batch} material={batch[0].material} type={batch[0].type} />
      ))}
    </>
  );
}

function InstancedMemberGroup({ members, material, type }: { members: StructuralMember[]; material: StructuralMaterial; type: StructuralMember['type'] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const xAxis = useMemo(() => new THREE.Vector3(1, 0, 0), []);
  const yAxis = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const profile = memberProfile(type);

  useEffect(() => {
    if (!ref.current) return;
    members.forEach((member, index) => {
      const start = new THREE.Vector3(...member.start);
      const end = new THREE.Vector3(...member.end);
      const dir = end.clone().sub(start);
      const length = Math.max(dir.length(), 0.03);
      const mid = start.clone().add(end).multiplyScalar(0.5);
      dummy.position.copy(mid);
      const normalized = dir.normalize();
      if (profile === 'round') {
        const diameter = Math.max(member.sectionW, member.sectionH);
        dummy.quaternion.setFromUnitVectors(yAxis, normalized);
        dummy.scale.set(diameter, length, diameter);
      } else {
        dummy.quaternion.setFromUnitVectors(xAxis, normalized);
        dummy.scale.set(length, member.sectionH, member.sectionW);
      }
      dummy.updateMatrix();
      ref.current!.setMatrixAt(index, dummy.matrix);
    });
    ref.current.instanceMatrix.needsUpdate = true;
  }, [members, dummy, xAxis, yAxis, profile]);

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, members.length]} castShadow receiveShadow>
      {profile === 'round'
        ? <cylinderGeometry args={[0.5, 0.5, 1, type === 'torque_tube' ? 32 : 18]} />
        : <boxGeometry args={[1, 1, 1]} />}
      <meshStandardMaterial {...materialProps(material)} />
    </instancedMesh>
  );
}

function Foundation3D({ foundation }: { foundation: StructuralAssembly['foundations'][number] }) {
  const baseY = foundation.elevationM ?? 0;
  const y = baseY - Math.max(foundation.depthM, 0.05) / 2;
  if (foundation.type === 'ballast') {
    return (
      <group position={[foundation.positionX, baseY, foundation.positionZ]}>
        <mesh position={[0, 0.09, 0]} castShadow receiveShadow>
          <boxGeometry args={[foundation.widthM * 1.05, 0.18, foundation.widthM * 0.5]} />
          <meshStandardMaterial color="#a3a3a3" roughness={0.95} />
        </mesh>
        <mesh position={[0, 0.195, 0]} castShadow receiveShadow>
          <boxGeometry args={[foundation.widthM * 0.65, 0.03, foundation.widthM * 0.32]} />
          <meshStandardMaterial color="#71717a" metalness={0.35} roughness={0.45} />
        </mesh>
      </group>
    );
  }

  if (foundation.type === 'l_foot' || foundation.type === 'roof_hook') {
    return (
      <group position={[foundation.positionX, baseY, foundation.positionZ]}>
        <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
          <boxGeometry args={[foundation.widthM, 0.05, foundation.widthM * 0.58]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.22} />
        </mesh>
        <mesh position={[0, 0.11, -foundation.widthM * 0.18]} castShadow receiveShadow>
          <boxGeometry args={[foundation.widthM * 0.24, 0.18, 0.035]} />
          <meshStandardMaterial color="#e2e8f0" metalness={0.75} roughness={0.2} />
        </mesh>
        <mesh position={[foundation.widthM * 0.28, 0.058, foundation.widthM * 0.18]} castShadow receiveShadow>
          <cylinderGeometry args={[0.018, 0.018, 0.012, 12]} />
          <meshStandardMaterial color="#334155" metalness={0.9} roughness={0.2} />
        </mesh>
        <mesh position={[-foundation.widthM * 0.28, 0.058, foundation.widthM * 0.18]} castShadow receiveShadow>
          <cylinderGeometry args={[0.018, 0.018, 0.012, 12]} />
          <meshStandardMaterial color="#334155" metalness={0.9} roughness={0.2} />
        </mesh>
      </group>
    );
  }

  return (
    <group position={[foundation.positionX, 0, foundation.positionZ]}>
      <mesh position={[0, y, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[foundation.widthM / 2, foundation.widthM / 2, Math.max(foundation.depthM, 0.35), 24]} />
        <meshStandardMaterial color={foundation.type === 'rcc_footing' ? '#8b8f98' : '#475569'} metalness={foundation.type === 'rcc_footing' ? 0 : 0.55} roughness={0.72} />
      </mesh>
      {foundation.type === 'screw_pile' && [0.35, 0.6, 0.85].map(offset => (
        <mesh key={offset} position={[0, baseY - offset, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
          <torusGeometry args={[foundation.widthM * 0.32, 0.012, 8, 28]} />
          <meshStandardMaterial color="#64748b" metalness={0.65} roughness={0.35} />
        </mesh>
      ))}
      <mesh position={[0, baseY + 0.025, 0]} castShadow receiveShadow>
        <boxGeometry args={[foundation.widthM * 1.15, 0.05, foundation.widthM * 1.15]} />
        <meshStandardMaterial color="#64748b" metalness={0.65} roughness={0.32} />
      </mesh>
    </group>
  );
}

type MemberProfile = 'round' | 'rect';

function memberProfile(type: StructuralMember['type']): MemberProfile {
  if (['column', 'brace', 'torque_tube', 'bearing'].includes(type)) return 'round';
  return 'rect';
}

function materialProps(material: StructuralMaterial): THREE.MeshStandardMaterialParameters {
  switch (material) {
    case 'aluminum':
      return { color: '#d7dee4', metalness: 0.88, roughness: 0.18, envMapIntensity: 0.7 };
    case 'steel_galv':
      return { color: '#52616f', metalness: 0.82, roughness: 0.28, envMapIntensity: 0.55 };
    case 'stainless':
      return { color: '#f1f5f9', metalness: 0.94, roughness: 0.16, envMapIntensity: 0.8 };
    case 'concrete':
      return { color: '#a3a3a3', metalness: 0, roughness: 0.96 };
    default:
      return { color: '#64748b', metalness: 0.6, roughness: 0.35 };
  }
}

const leafShape = new THREE.Shape();
leafShape.moveTo(0, 0.5);
leafShape.quadraticCurveTo(0.5, 0, 0, -0.5);
leafShape.quadraticCurveTo(-0.5, 0, 0, 0.5);
const sharedLeafGeo = new THREE.ShapeGeometry(leafShape);

const trunkMat = new THREE.MeshStandardMaterial({ color: '#2b231d', roughness: 0.95, metalness: 0.0 });
const leafMatPine = new THREE.MeshStandardMaterial({ color: '#296336', roughness: 0.8, side: THREE.DoubleSide });
const leafMatOak = new THREE.MeshStandardMaterial({ color: '#447522', roughness: 0.8, side: THREE.DoubleSide });

function ProceduralTree3D({ tH, cH, cR, type }: { tH: number, cH: number, cR: number, type: string }) {
  const leafCount = type === 'pine' ? 4000 : 3500;
  
  const { leaves, colors, branches } = useMemo(() => {
    const branchesData = [];
    branchesData.push({ start: [0, 0, 0], end: [0, tH, 0], radius: cR * 0.1 });
    const branchTips = [];
    const numMainBranches = type === 'pine' ? 12 : 8;
    
    for (let i = 0; i < numMainBranches; i++) {
      const startY = tH * (0.3 + Math.random() * 0.7);
      const angle = (i / numMainBranches) * Math.PI * 2 + Math.random();
      const length = cR * (0.5 + Math.random() * 0.5);
      
      const endX = Math.cos(angle) * length;
      const endY = startY + cH * (type === 'pine' ? (0.1 + Math.random() * 0.3) : (0.2 + Math.random() * 0.6));
      const endZ = Math.sin(angle) * length;
      
      branchesData.push({ start: [0, startY, 0], end: [endX, endY, endZ], radius: cR * 0.05 });
      branchTips.push([endX, endY, endZ]);
      
      for (let j = 0; j < 2; j++) {
        const subLen = length * 0.5;
        const subAngle = angle + (Math.random() - 0.5);
        const subEndX = endX + Math.cos(subAngle) * subLen;
        const subEndY = endY + cH * (type === 'pine' ? 0.1 : (0.1 + Math.random() * 0.3));
        const subEndZ = endZ + Math.sin(subAngle) * subLen;
        branchesData.push({ start: [endX, endY, endZ], end: [subEndX, subEndY, subEndZ], radius: cR * 0.02 });
        branchTips.push([subEndX, subEndY, subEndZ]);
      }
    }

    const matrices = new Float32Array(leafCount * 16);
    const cols = new Float32Array(leafCount * 3);
    const colorObj = new THREE.Color();
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    
    // Base colors that are vibrant and natural
    const baseColor = type === 'pine' ? new THREE.Color('#296336') : new THREE.Color('#447522');
    const highlightColor = type === 'pine' ? new THREE.Color('#3da154') : new THREE.Color('#68a832');
    const darkColor = type === 'pine' ? new THREE.Color('#13361a') : new THREE.Color('#23450c');
    
    for (let i = 0; i < leafCount; i++) {
      const tip = branchTips[Math.floor(Math.random() * branchTips.length)];
      let dx = (Math.random() - 0.5) * cR * 1.5;
      let dy = (Math.random() - 0.5) * cH * 0.8;
      let dz = (Math.random() - 0.5) * cR * 1.5;
      
      if (type === 'pine') {
         dy = (Math.random() - 0.2) * cH * 0.8;
         const dist = Math.sqrt((dx*dx) + (dz*dz));
         const maxRadius = (1 - (dy / cH)) * cR;
         if (dist > maxRadius) {
           dx = (dx / dist) * maxRadius;
           dz = (dz / dist) * maxRadius;
         }
      } else {
         const dist = Math.sqrt((dx*dx)/(cR*cR) + (dy*dy)/(cH*cH) + (dz*dz)/(cR*cR));
         if (dist > 1) {
           dx /= dist; dy /= dist; dz /= dist;
         }
      }
      
      pos.set(tip[0] + dx, tip[1] + dy, tip[2] + dz);
      q.setFromEuler(new THREE.Euler(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI));
      const scaleVal = 0.15 + Math.random() * 0.2; // Back to normal size
      s.set(scaleVal, scaleVal, scaleVal);
      m.compose(pos, q, s);
      m.toArray(matrices, i * 16);
      
      // Mix between dark, base, and highlight randomly for rich vibrant texture
      const colorMix = Math.random();
      if (colorMix < 0.3) {
         colorObj.copy(darkColor).lerp(baseColor, Math.random());
      } else if (colorMix > 0.8) {
         colorObj.copy(baseColor).lerp(highlightColor, Math.random());
      } else {
         colorObj.copy(baseColor).lerp(new THREE.Color(type === 'pine' ? '#215c32' : '#578c31'), Math.random());
      }
      colorObj.toArray(cols, i * 3);
    }
    
    return { leaves: matrices, colors: cols, branches: branchesData };
  }, [tH, cH, cR, type, leafCount]);

  const leafRef = useRef<THREE.InstancedMesh>(null);
  
  useEffect(() => {
    if (leafRef.current) {
      const m = new THREE.Matrix4();
      const c = new THREE.Color();
      for (let i = 0; i < leafCount; i++) {
        m.fromArray(leaves, i * 16);
        c.fromArray(colors, i * 3);
        leafRef.current.setMatrixAt(i, m);
        leafRef.current.setColorAt(i, c);
      }
      leafRef.current.instanceMatrix.needsUpdate = true;
      if (leafRef.current.instanceColor) leafRef.current.instanceColor.needsUpdate = true;
    }
  }, [leaves, colors, leafCount]);

  return (
    <group>
      {branches.map((br, idx) => {
         const start = new THREE.Vector3(...br.start);
         const end = new THREE.Vector3(...br.end);
         const dir = end.clone().sub(start);
         const len = dir.length();
         const mid = start.clone().add(end).multiplyScalar(0.5);
         const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
         
         return (
           <mesh key={idx} position={mid} quaternion={quaternion} castShadow receiveShadow material={trunkMat}>
             <cylinderGeometry args={[br.radius * 0.7, br.radius, len, 6]} />
           </mesh>
         )
      })}
      <instancedMesh ref={leafRef} args={[sharedLeafGeo, type === 'pine' ? leafMatPine : leafMatOak, leafCount]} castShadow receiveShadow />
    </group>
  );
}

function Obstruction3D({ obs, pxPerMeter, store }: { obs: any; pxPerMeter: number; store: any }) {
  // Find the roof this obstruction belongs to
  const roof = store.roofs.find((r: any) => r.id === obs.roofId);
  const roofHeight = roof ? (roof.baseHeight || 0) + (roof.height || 3) : -0.1;

  if (obs.type === 'cylinder' && obs.center) {
    return (
      <mesh position={[obs.center.x / pxPerMeter, roofHeight + obs.height / 2, obs.center.y / pxPerMeter]} castShadow>
        <cylinderGeometry args={[(obs.radius || 15) / pxPerMeter, (obs.radius || 15) / pxPerMeter, obs.height, 16]} />
        <meshStandardMaterial color="#ef4444" opacity={0.6} transparent />
      </mesh>
    );
  }

  if (obs.type === 'tree' && obs.center) {
    const tH = obs.trunkHeight || 3;
    const cH = obs.crownHeight || 4;
    const cR = obs.crownRadius || 2.5;
    const type = obs.treeModel || 'oak';

    return (
      <group position={[obs.center.x / pxPerMeter, roofHeight, obs.center.y / pxPerMeter]}>
        <ProceduralTree3D tH={tH} cH={cH} cR={cR} type={type} />
      </group>
    );
  }

  if (obs.type === 'handrail' && obs.vertices.length >= 2) {
    const height = obs.height || 1.1; // 1.1m is standard handrail height
    const railColor = "#374151"; // Blackish Silver Metal
    const baseColor = "#64748b"; // Industrial Grey
    const postSpacing = 1.5; // meters between posts

    const roofTop = roofHeight + 0.2; // 0.2 is the roof slab thickness, bases must sit on top
    const posts: THREE.Vector3[] = [];
    const segments: { start: THREE.Vector3; end: THREE.Vector3; length: number }[] = [];

    // For each segment in the polyline
    for (let i = 0; i < obs.vertices.length - 1; i++) {
      const v1 = new THREE.Vector3(obs.vertices[i].x / pxPerMeter, roofTop, obs.vertices[i].y / pxPerMeter);
      const v2 = new THREE.Vector3(obs.vertices[i+1].x / pxPerMeter, roofTop, obs.vertices[i+1].y / pxPerMeter);
      
      const dir = v2.clone().sub(v1);
      const len = dir.length();
      const norm = dir.clone().normalize();
      
      segments.push({ start: v1, end: v2, length: len });
      
      // Always put a post at the start vertex
      posts.push(v1.clone());
      
      // Distribute posts evenly along the segment
      const numPosts = Math.floor(len / postSpacing);
      if (numPosts > 0) {
        const actualSpacing = len / (numPosts + 1);
        for (let j = 1; j <= numPosts; j++) {
          posts.push(v1.clone().add(norm.clone().multiplyScalar(j * actualSpacing)));
        }
      }
      
      // The end vertex will be handled by the next segment's start vertex,
      // EXCEPT for the last segment where we must explicitly add the final post
      if (i === obs.vertices.length - 2) {
        posts.push(v2.clone());
      }
    }

    return (
      <group>
        {/* Draw straight rail segments instead of a continuous spline to prevent overshoot artifacts */}
        {segments.map((seg, idx) => {
          const mid = seg.start.clone().add(seg.end).multiplyScalar(0.5);
          const topMid = new THREE.Vector3(mid.x, mid.y + height, mid.z);
          const midMid = new THREE.Vector3(mid.x, mid.y + height / 2, mid.z);
          
          // Rotation to align cylinder with the segment
          const dir = seg.end.clone().sub(seg.start).normalize();
          const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
          const euler = new THREE.Euler().setFromQuaternion(quaternion);

          return (
            <group key={`seg-${idx}`}>
              {/* Top Rail Segment */}
              <mesh position={[topMid.x, topMid.y, topMid.z]} rotation={euler} castShadow>
                <cylinderGeometry args={[0.025, 0.025, seg.length, 8]} />
                <meshStandardMaterial color={railColor} metalness={0.8} roughness={0.3} />
              </mesh>
              {/* Mid Rail Segment */}
              <mesh position={[midMid.x, midMid.y, midMid.z]} rotation={euler} castShadow>
                <cylinderGeometry args={[0.02, 0.02, seg.length, 8]} />
                <meshStandardMaterial color={railColor} metalness={0.8} roughness={0.3} />
              </mesh>
              
              {/* Corner joints (spheres) to make corners look smooth and connected */}
              <mesh position={[seg.start.x, seg.start.y + height, seg.start.z]} castShadow>
                <sphereGeometry args={[0.025, 8, 8]} />
                <meshStandardMaterial color={railColor} metalness={0.8} roughness={0.3} />
              </mesh>
              <mesh position={[seg.start.x, seg.start.y + height / 2, seg.start.z]} castShadow>
                <sphereGeometry args={[0.02, 8, 8]} />
                <meshStandardMaterial color={railColor} metalness={0.8} roughness={0.3} />
              </mesh>
              
              {/* End joint for the very last segment */}
              {idx === segments.length - 1 && (
                <>
                  <mesh position={[seg.end.x, seg.end.y + height, seg.end.z]} castShadow>
                    <sphereGeometry args={[0.025, 8, 8]} />
                    <meshStandardMaterial color={railColor} metalness={0.8} roughness={0.3} />
                  </mesh>
                  <mesh position={[seg.end.x, seg.end.y + height / 2, seg.end.z]} castShadow>
                    <sphereGeometry args={[0.02, 8, 8]} />
                    <meshStandardMaterial color={railColor} metalness={0.8} roughness={0.3} />
                  </mesh>
                </>
              )}
            </group>
          );
        })}

        {/* Posts and Bases */}
        {posts.map((pos, idx) => (
          <group key={`post-${idx}`} position={[pos.x, pos.y, pos.z]}>
            {/* Post pole (yellow) */}
            <mesh position={[0, height / 2, 0]} castShadow>
              <cylinderGeometry args={[0.025, 0.025, height, 8]} />
              <meshStandardMaterial color={railColor} metalness={0.8} roughness={0.3} />
            </mesh>
            {/* Post Base Collar (grey) */}
            <mesh position={[0, 0.08, 0]} castShadow>
              <cylinderGeometry args={[0.028, 0.03, 0.16, 8]} />
              <meshStandardMaterial color={baseColor} metalness={0.6} roughness={0.6} />
            </mesh>
            {/* Flat Base Plate (grey) */}
            <mesh position={[0, 0.01, 0]} castShadow>
              <boxGeometry args={[0.25, 0.02, 0.25]} />
              <meshStandardMaterial color={baseColor} metalness={0.6} roughness={0.6} />
            </mesh>
          </group>
        ))}
      </group>
    );
  }

  if (obs.type === 'tank' && obs.center) return <Tank3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'dish' && obs.center) return <Dish3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'chimney' && obs.center) return <Chimney3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'windmill' && obs.center) return <Windmill3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'building' && obs.vertices.length >= 3) return <GenericExtrusion3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} color="#d1d5db" roughness={0.9} />;
  if (obs.type === 'elevated' && obs.vertices.length >= 3) return <GenericExtrusion3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} color="#4b5563" metalness={0.6} roughness={0.4} />;
  if (obs.type === 'other' && obs.vertices.length >= 3) return <GenericExtrusion3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} color="#9ca3af" roughness={0.7} />;
  if (obs.type === 'solar_wh' && obs.vertices.length >= 3) return <SolarWH3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'ladder' && obs.vertices.length >= 3) return <Ladder3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'walkway' && obs.vertices.length >= 3) return <Walkway3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'safety_line' && obs.vertices.length >= 2) return <SafetyLine3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'property_line' && obs.vertices.length >= 2) return <PropertyLine3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;

  // Polygon/rectangle obstruction
  if (obs.vertices.length >= 3) {
    const shape = new THREE.Shape();
    const pts = obs.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
    shape.moveTo(pts[0].x, pts[0].y);
    pts.slice(1).forEach((p: any) => shape.lineTo(p.x, p.y));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: obs.height || 0.6, bevelEnabled: false });

    return (
      <group rotation={[-Math.PI / 2, 0, 0]} position={[0, roofHeight, 0]}>
        <mesh geometry={geo} castShadow>
          <meshStandardMaterial color="#ef4444" opacity={0.5} transparent />
        </mesh>
      </group>
    );
  }

  return null;
}

// ─── Generative 3D Obstruction Components ─────────────────────────────────────

function Tank3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  const r = (obs.radius || 15) / pxPerMeter;
  const h = obs.height || 2;
  const cx = obs.center.x / pxPerMeter;
  const cy = obs.center.y / pxPerMeter;
  
  const tankColor = "#374151"; // Dark grey plastic
  const matProps = { color: tankColor, roughness: 0.7, metalness: 0.1 };
  
  // Horizontal ribs
  const numRibs = 7;
  const ribs = [];
  for(let i=1; i<=numRibs; i++) {
    ribs.push(i / (numRibs + 1));
  }

  return (
    <group position={[cx, roofHeight, cy]}>
      {/* Tank Base */}
      <mesh position={[0, 0.05, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[r * 0.98, r * 1.0, 0.1, 32]} />
        <meshStandardMaterial {...matProps} />
      </mesh>
      
      {/* Main Body */}
      <mesh position={[0, h/2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[r, r, h, 32]} />
        <meshStandardMaterial {...matProps} />
      </mesh>
      
      {/* Horizontal Ribs */}
      {ribs.map(ratio => (
        <mesh key={ratio} position={[0, h * ratio, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
          <torusGeometry args={[r, 0.03, 8, 32]} />
          <meshStandardMaterial {...matProps} />
        </mesh>
      ))}
      
      {/* Conical Top */}
      <mesh position={[0, h + 0.15, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[r * 0.3, r, 0.3, 32]} />
        <meshStandardMaterial {...matProps} />
      </mesh>
      
      {/* Vertical Support Tabs on Top */}
      {[0, Math.PI/2, Math.PI, Math.PI*1.5].map((angle, i) => (
        <mesh key={i} position={[Math.cos(angle) * r * 0.5, h + 0.15, Math.sin(angle) * r * 0.5]} rotation={[0, -angle, 0]} castShadow receiveShadow>
          <boxGeometry args={[r * 0.4, 0.35, 0.1]} />
          <meshStandardMaterial {...matProps} />
        </mesh>
      ))}
      
      {/* Top Cap Ring */}
      <mesh position={[0, h + 0.32, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[r * 0.32, r * 0.32, 0.05, 32]} />
        <meshStandardMaterial {...matProps} />
      </mesh>
      
      {/* Top Cap Lid */}
      <mesh position={[0, h + 0.35, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[r * 0.35, r * 0.35, 0.02, 32]} />
        <meshStandardMaterial {...matProps} />
      </mesh>
    </group>
  );
}

function Dish3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  const r = (obs.radius || 15) / pxPerMeter; // Typically 0.5 to 1.5 meters
  const cx = obs.center.x / pxPerMeter;
  const cy = obs.center.y / pxPerMeter;
  
  const dishColor = "#4b5563"; // dark grey
  const mountColor = "#94a3b8"; // lighter grey metal
  const lnbColor = "#111827"; // almost black
  
  // Base rotation (yaw) and dish pitch
  const yaw = Math.PI / 4; 
  const pitch = Math.PI / 6;

  return (
    <group position={[cx, roofHeight, cy]} rotation={[0, yaw, 0]}>
      {/* Heavy Duty Base Mount Bracket */}
      <mesh position={[0, 0.05, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.2, 0.1, 0.2]} />
        <meshStandardMaterial color={mountColor} metalness={0.7} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.15, 0]} rotation={[0, 0, Math.PI/2]} castShadow receiveShadow>
        <cylinderGeometry args={[0.08, 0.08, 0.1, 16]} />
        <meshStandardMaterial color={mountColor} metalness={0.7} roughness={0.4} />
      </mesh>

      {/* Main Angled Support Arm */}
      <mesh position={[0, 0.4, 0.2]} rotation={[Math.PI / 4, 0, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.04, 0.04, 0.8, 16]} />
        <meshStandardMaterial color={mountColor} metalness={0.7} roughness={0.4} />
      </mesh>

      {/* Dish Assembly Group (located at the end of the support arm) */}
      <group position={[0, 0.7, 0.5]} rotation={[-pitch, 0, 0]}>
        
        {/* Back mounting plate */}
        <mesh position={[0, 0, -0.05]} castShadow receiveShadow>
          <boxGeometry args={[0.15, 0.15, 0.05]} />
          <meshStandardMaterial color={mountColor} metalness={0.6} />
        </mesh>

        {/* The Dish Parabola (offset by +r so the back of the dish rests at the origin) */}
        <mesh position={[0, 0, r]} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
          <sphereGeometry args={[r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 4]} />
          <meshStandardMaterial color={dishColor} roughness={0.6} metalness={0.2} side={THREE.DoubleSide} />
        </mesh>
        
        {/* LNB Support Arm */}
        <mesh position={[0, -r * 0.25, r * 0.5]} rotation={[Math.atan2(0.6, 0.5), 0, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.015, 0.015, r * 0.8, 8]} />
          <meshStandardMaterial color={mountColor} metalness={0.5} />
        </mesh>

        {/* LNB Receiver Unit at focal point */}
        <group position={[0, 0, r * 0.8]}>
          {/* LNB Head (White/Light grey) */}
          <mesh position={[0, 0, -0.05]} rotation={[Math.PI/2, 0, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.03, 0.03, 0.08, 16]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.3} />
          </mesh>
          {/* LNB Body (Black block) */}
          <mesh position={[0, -0.02, 0.05]} castShadow receiveShadow>
            <boxGeometry args={[0.06, 0.08, 0.12]} />
            <meshStandardMaterial color={lnbColor} roughness={0.5} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

function Chimney3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  const r = (obs.radius || 15) / pxPerMeter;
  const h = Math.max(obs.height || 0.6, 0.1);
  const cx = obs.center.x / pxPerMeter;
  const cy = obs.center.y / pxPerMeter;
  return (
    <group position={[cx, roofHeight, cy]}>
      {/* Main Brick Body */}
      <mesh position={[0, h/2, 0]} castShadow receiveShadow>
        <boxGeometry args={[r*2, h, r*2]} />
        <meshStandardMaterial color="#991b1b" roughness={0.95} />
      </mesh>
      {/* Top Concrete Crown */}
      <mesh position={[0, h + 0.05, 0]} castShadow receiveShadow>
        <boxGeometry args={[r*2.2, 0.1, r*2.2]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.9} />
      </mesh>
      {/* Metal Flue Pipe */}
      <mesh position={[0, h + 0.3, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[r*0.6, r*0.6, 0.5, 16]} />
        <meshStandardMaterial color="#64748b" metalness={0.8} roughness={0.4} />
      </mesh>
      {/* Flue Cap */}
      <mesh position={[0, h + 0.6, 0]} castShadow receiveShadow>
        <coneGeometry args={[r*0.9, 0.2, 16]} />
        <meshStandardMaterial color="#475569" metalness={0.6} />
      </mesh>
      {/* Hollow hole */}
      <mesh position={[0, h, 0]} castShadow receiveShadow>
        <boxGeometry args={[r*1.4, 0.05, r*1.4]} />
        <meshStandardMaterial color="#020617" roughness={1} />
      </mesh>
    </group>
  );
}

function Windmill3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  const r = (obs.radius || 15) / pxPerMeter;
  const h = obs.height || 8;
  const cx = obs.center.x / pxPerMeter;
  const cy = obs.center.y / pxPerMeter;
  
  const rotorRef = useRef<THREE.Group>(null);
  useFrame(() => {
    if (rotorRef.current) {
      rotorRef.current.rotation.z -= 0.03;
    }
  });

  return (
    <group position={[cx, roofHeight, cy]}>
      {/* Tapered Tower */}
      <mesh position={[0, h/2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[r * 0.06, r * 0.15, h, 32]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.4} metalness={0.2} />
      </mesh>
      
      {/* Nacelle (Generator Housing) */}
      <mesh position={[0, h, -r * 0.25]} rotation={[Math.PI/2, 0, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[r * 0.15, r * 0.15, r * 0.6, 32]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.5} metalness={0.1} />
      </mesh>
      {/* Nacelle back dome */}
      <mesh position={[0, h, -r * 0.55]} castShadow receiveShadow>
        <sphereGeometry args={[r * 0.15, 32, 32]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.5} metalness={0.1} />
      </mesh>

      {/* Rotor Hub & Blades */}
      <group position={[0, h, 0]} ref={rotorRef}>
        {/* Hub Dome */}
        <mesh position={[0, 0, r * 0.08]} castShadow receiveShadow>
          <sphereGeometry args={[r * 0.15, 32, 32]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.4} />
        </mesh>
        
        {/* Sleek Aerodynamic Blades */}
        {[0, 1, 2].map(i => {
          const angle = (i * Math.PI * 2) / 3;
          return (
            <group key={i} rotation={[0, 0, -angle]}>
              <mesh position={[0, r * 1.5, r * 0.08]} rotation={[0, Math.PI / 12, 0]} scale={[1, 1, 0.1]} castShadow receiveShadow>
                <coneGeometry args={[r * 0.12, r * 3.0, 32]} />
                <meshStandardMaterial color="#cbd5e1" roughness={0.3} />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
}

function GenericExtrusion3D({ obs, roofHeight, pxPerMeter, color, metalness = 0, roughness = 0.8 }: { obs: any; roofHeight: number; pxPerMeter: number, color: string, metalness?: number, roughness?: number }) {
  const h = obs.height || 0.6;
  const pts = obs.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
  if (pts.length < 3) return null;
  const centerX = pts.reduce((sum: number, p: any) => sum + p.x, 0) / pts.length;
  const centerY = pts.reduce((sum: number, p: any) => sum + p.y, 0) / pts.length;
  
  const shape = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(pts[0].x - centerX, pts[0].y - centerY);
    for (let i = 1; i < pts.length; i++) {
      s.lineTo(pts[i].x - centerX, pts[i].y - centerY);
    }
    s.closePath();
    return s;
  }, [pts, centerX, centerY]);

  return (
    <group position={[centerX, roofHeight, centerY]}>
      <mesh castShadow receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <extrudeGeometry args={[shape, { depth: h, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 }]} />
        <meshStandardMaterial color={color} metalness={metalness} roughness={roughness} />
      </mesh>
    </group>
  );
}

function SolarWH3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  const pts = obs.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
  if (pts.length < 3) return null;
  const centerX = pts.reduce((sum: number, p: any) => sum + p.x, 0) / pts.length;
  const centerY = pts.reduce((sum: number, p: any) => sum + p.y, 0) / pts.length;
  
  const width = Math.abs(pts[0].x - pts[1].x) || 1;
  const length = Math.abs(pts[0].y - pts[2].y) || 2;
  const h = obs.height || 1.2;
  const tubeCount = Math.max(5, Math.floor((width * 0.9) / 0.1));

  const frameColor = "#005c6e"; // teal/cyan blue
  const tankColor = "#111827"; // black body
  const tubeColor = "#0f172a"; // dark blue/black tubes
  const silver = "#cbd5e1";

  const tankRadius = 0.25;
  const tankY = h;
  const tankZ = -length * 0.35;
  
  const bottomY = 0.1;
  const bottomZ = length * 0.35;
  
  const dz = bottomZ - tankZ;
  const dy = bottomY - tankY;
  
  const tubeLen = Math.sqrt(dz*dz + dy*dy);
  const midY = (tankY + bottomY) / 2;
  const midZ = (tankZ + bottomZ) / 2;

  const tiltAngle = Math.atan2(dz, dy);

  return (
    <group position={[centerX, roofHeight, centerY]}>
      {/* Vacuum Tubes Group */}
      <group position={[0, midY, midZ]} rotation={[tiltAngle, 0, 0]}>
        {/* Support rail under the tubes (bottom edge) */}
        <mesh position={[0, tubeLen/2, -0.05]} rotation={[0, 0, Math.PI/2]} castShadow receiveShadow>
            <cylinderGeometry args={[0.02, 0.02, width * 0.9, 8]} />
            <meshStandardMaterial color={frameColor} metalness={0.5} />
        </mesh>
        
        {Array.from({ length: tubeCount }).map((_, i) => {
          const xPos = -width * 0.42 + (i * (width * 0.84) / (tubeCount - 1));
          return (
            <mesh key={i} position={[xPos, 0, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.035, 0.035, tubeLen, 16]} />
              <meshStandardMaterial color={tubeColor} metalness={0.9} roughness={0.1} />
            </mesh>
          );
        })}
      </group>

      {/* Main Storage Tank at top */}
      <mesh position={[0, tankY, tankZ]} rotation={[0, 0, Math.PI/2]} castShadow receiveShadow>
        <cylinderGeometry args={[tankRadius, tankRadius, width * 1.0, 32]} />
        <meshStandardMaterial color={tankColor} metalness={0.4} roughness={0.4} />
      </mesh>
      
      {/* Tank End Caps (Cyan rims) */}
      <mesh position={[width * 0.5, tankY, tankZ]} rotation={[0, 0, Math.PI/2]} castShadow receiveShadow>
        <cylinderGeometry args={[tankRadius + 0.01, tankRadius + 0.01, 0.06, 32]} />
        <meshStandardMaterial color={frameColor} metalness={0.5} />
      </mesh>
      <mesh position={[-width * 0.5, tankY, tankZ]} rotation={[0, 0, Math.PI/2]} castShadow receiveShadow>
        <cylinderGeometry args={[tankRadius + 0.01, tankRadius + 0.01, 0.06, 32]} />
        <meshStandardMaterial color={frameColor} metalness={0.5} />
      </mesh>
      
      {/* Silver Nuts on End Caps */}
      <mesh position={[width * 0.53, tankY + 0.1, tankZ]} rotation={[0, 0, Math.PI/2]} castShadow receiveShadow>
        <cylinderGeometry args={[0.03, 0.03, 0.02, 16]} />
        <meshStandardMaterial color={silver} metalness={0.9} />
      </mesh>
      <mesh position={[width * 0.53, tankY - 0.1, tankZ]} rotation={[0, 0, Math.PI/2]} castShadow receiveShadow>
        <cylinderGeometry args={[0.03, 0.03, 0.02, 16]} />
        <meshStandardMaterial color={silver} metalness={0.9} />
      </mesh>
      
      {/* Back Support Legs */}
      <mesh position={[-width * 0.45, tankY / 2, tankZ]} castShadow receiveShadow>
        <cylinderGeometry args={[0.02, 0.02, tankY, 8]} />
        <meshStandardMaterial color={frameColor} metalness={0.5} />
      </mesh>
      <mesh position={[width * 0.45, tankY / 2, tankZ]} castShadow receiveShadow>
        <cylinderGeometry args={[0.02, 0.02, tankY, 8]} />
        <meshStandardMaterial color={frameColor} metalness={0.5} />
      </mesh>

      {/* Front Support Legs */}
      <mesh position={[-width * 0.45, bottomY / 2, bottomZ]} castShadow receiveShadow>
        <cylinderGeometry args={[0.02, 0.02, bottomY, 8]} />
        <meshStandardMaterial color={frameColor} metalness={0.5} />
      </mesh>
      <mesh position={[width * 0.45, bottomY / 2, bottomZ]} castShadow receiveShadow>
        <cylinderGeometry args={[0.02, 0.02, bottomY, 8]} />
        <meshStandardMaterial color={frameColor} metalness={0.5} />
      </mesh>

      {/* Side Rails (Holding the tubes) */}
      <mesh position={[-width * 0.45, midY, midZ]} rotation={[tiltAngle, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.03, tubeLen + 0.1, 0.05]} />
        <meshStandardMaterial color={frameColor} metalness={0.5} />
      </mesh>
      <mesh position={[width * 0.45, midY, midZ]} rotation={[tiltAngle, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.03, tubeLen + 0.1, 0.05]} />
        <meshStandardMaterial color={frameColor} metalness={0.5} />
      </mesh>

      {/* Back X-Brace */}
      <mesh position={[0, tankY / 2, tankZ]} rotation={[0, 0, Math.atan2(width * 0.9, tankY)]} castShadow receiveShadow>
        <cylinderGeometry args={[0.01, 0.01, Math.sqrt(Math.pow(width*0.9, 2) + Math.pow(tankY, 2)), 8]} />
        <meshStandardMaterial color={frameColor} metalness={0.5} />
      </mesh>
      <mesh position={[0, tankY / 2, tankZ]} rotation={[0, 0, -Math.atan2(width * 0.9, tankY)]} castShadow receiveShadow>
        <cylinderGeometry args={[0.01, 0.01, Math.sqrt(Math.pow(width*0.9, 2) + Math.pow(tankY, 2)), 8]} />
        <meshStandardMaterial color={frameColor} metalness={0.5} />
      </mesh>
    </group>
  );
}

function Ladder3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  const pts = obs.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
  if (pts.length < 3) return null;
  const centerX = pts.reduce((sum: number, p: any) => sum + p.x, 0) / pts.length;
  const centerY = pts.reduce((sum: number, p: any) => sum + p.y, 0) / pts.length;
  
  const width = Math.abs(pts[0].x - pts[1].x) || 0.6;
  const length = Math.abs(pts[0].y - pts[2].y) || 2;
  
  const surfaceHeight = obs.roofId ? roofHeight + 0.2 : roofHeight;

  return (
    <group position={[centerX, surfaceHeight + 0.05, centerY]}>
      {/* Rails */}
      <mesh position={[-width/2, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.05, 0.1, length]} />
        <meshStandardMaterial color="#9ca3af" metalness={0.8} />
      </mesh>
      <mesh position={[width/2, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.05, 0.1, length]} />
        <meshStandardMaterial color="#9ca3af" metalness={0.8} />
      </mesh>
      {/* Rungs */}
      {Array.from({ length: Math.floor(length / 0.3) }).map((_, i) => (
        <mesh key={i} position={[0, 0, -length/2 + i * 0.3 + 0.15]} rotation={[0, 0, Math.PI/2]} castShadow receiveShadow>
          <cylinderGeometry args={[0.015, 0.015, width, 8]} />
          <meshStandardMaterial color="#9ca3af" metalness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

function Walkway3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  const vts = JSON.stringify(obs.vertices);
  
  const shape = useMemo(() => {
    // Reversing the array ensures proper counter-clockwise winding order for THREE.Shape
    const pts = obs.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: -v.y / pxPerMeter })).reverse();
    const s = new THREE.Shape();
    if (pts.length === 0) return s;
    
    s.moveTo(pts[0].x, pts[0].y);
    pts.slice(1).forEach((p: any) => s.lineTo(p.x, p.y));
    s.closePath();
    
    return s;
  }, [vts, pxPerMeter]);

  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    
    // Base orange/yellow
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 0, 128, 128);
    
    // Hole (transparent)
    ctx.clearRect(16, 16, 96, 96);
    
    // 3D Bevels (inner shadows & highlights)
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(16, 16, 96, 12);
    ctx.fillRect(16, 16, 12, 96);
    
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.fillRect(16, 100, 96, 12);
    ctx.fillRect(100, 16, 12, 96);

    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(0, 0, 128, 6);
    ctx.fillRect(0, 0, 6, 128);

    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(0, 122, 128, 6);
    ctx.fillRect(122, 0, 6, 128);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 8); // 8 grid cells per meter (12.5cm x 12.5cm)
    return tex;
  }, []);

  if (obs.vertices.length < 3) return null;

  const surfaceHeight = obs.roofId ? roofHeight + 0.2 : roofHeight;

  return (
    <group rotation={[-Math.PI / 2, 0, 0]} position={[0, surfaceHeight, 0]}>
      <mesh castShadow receiveShadow>
        <extrudeGeometry args={[shape, { depth: 0.05, bevelEnabled: false }]} />
        <meshStandardMaterial 
          map={texture}
          color="#fbbf24"
          alphaTest={0.5}
          side={THREE.DoubleSide} 
          roughness={0.7}
        />
      </mesh>
    </group>
  );
}

function SafetyLine3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  const vts = JSON.stringify(obs.vertices);
  
  const segments = useMemo(() => {
    const pts = obs.vertices.map((v: any) => new THREE.Vector3(v.x / pxPerMeter, 0, v.y / pxPerMeter));
    const result = [];
    for (let i = 0; i < pts.length - 1; i++) {
      if (pts[i].distanceTo(pts[i+1]) > 0.01) {
        result.push({ start: pts[i], end: pts[i+1], length: pts[i].distanceTo(pts[i+1]) });
      }
    }
    return result;
  }, [vts, pxPerMeter]);

  const surfaceHeight = obs.roofId ? roofHeight + 0.2 : roofHeight;
  const bumperWidth = 0.15;
  const bumperHeight = 0.08;

  const stripeTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 0, 256, 256);
    
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(0, 128); ctx.lineTo(128, 0); ctx.lineTo(256, 0); ctx.lineTo(0, 256); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(256, 128); ctx.lineTo(128, 256); ctx.lineTo(256, 256); ctx.fill();
    
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }, []);

  return (
    <group position={[0, surfaceHeight + bumperHeight / 2, 0]}>
      {segments.map((seg, i) => {
        const mid = new THREE.Vector3().addVectors(seg.start, seg.end).multiplyScalar(0.5);
        const direction = new THREE.Vector3().subVectors(seg.end, seg.start).normalize();
        const angle = Math.atan2(direction.x, direction.z);
        
        const tex = stripeTexture.clone();
        tex.repeat.set(1, seg.length * 2);
        tex.needsUpdate = true;

        return (
          <group key={i}>
            <mesh position={[mid.x, mid.y, mid.z]} rotation={[0, angle, 0]} castShadow receiveShadow>
              <boxGeometry args={[bumperWidth, bumperHeight, seg.length]} />
              <meshStandardMaterial map={tex} roughness={0.7} />
            </mesh>
            <mesh position={[seg.start.x, seg.start.y, seg.start.z]} castShadow receiveShadow>
              <sphereGeometry args={[bumperWidth / 2, 16, 16]} />
              <meshStandardMaterial color="#eab308" roughness={0.7} />
            </mesh>
            {i === segments.length - 1 && (
              <mesh position={[seg.end.x, seg.end.y, seg.end.z]} castShadow receiveShadow>
                <sphereGeometry args={[bumperWidth / 2, 16, 16]} />
                <meshStandardMaterial color="#eab308" roughness={0.7} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}

function PropertyLine3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  const vts = JSON.stringify(obs.vertices);
  
  const segments = useMemo(() => {
    const pts = obs.vertices.map((v: any) => new THREE.Vector3(v.x / pxPerMeter, 0, v.y / pxPerMeter));
    const result = [];
    for (let i = 0; i < pts.length - 1; i++) {
      if (pts[i].distanceTo(pts[i+1]) > 0.01) {
        result.push({ start: pts[i], end: pts[i+1], length: pts[i].distanceTo(pts[i+1]) });
      }
    }
    return result;
  }, [vts, pxPerMeter]);

  const surfaceHeight = obs.roofId ? roofHeight + 0.2 : roofHeight;
  const wallHeight = 3.0;

  const fenceTex = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(59, 130, 246, 0.1)';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = 'rgba(96, 165, 250, 0.6)';
    ctx.fillRect(0, 0, 64, 2);
    ctx.fillRect(0, 0, 2, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }, []);

  return (
    <group position={[0, surfaceHeight, 0]}>
      {segments.map((seg, i) => {
        const mid = new THREE.Vector3().addVectors(seg.start, seg.end).multiplyScalar(0.5);
        const direction = new THREE.Vector3().subVectors(seg.end, seg.start).normalize();
        const angle = Math.atan2(direction.x, direction.z);
        
        const tex = fenceTex.clone();
        tex.repeat.set(seg.length * 2, wallHeight * 2);
        tex.needsUpdate = true;

        return (
          <group key={i}>
            <mesh position={[mid.x, wallHeight / 2, mid.z]} rotation={[0, angle, 0]}>
              <boxGeometry args={[0.02, wallHeight, seg.length]} />
              <meshStandardMaterial 
                map={tex} 
                transparent={true} 
                depthWrite={false}
                side={THREE.DoubleSide} 
                color="#60a5fa"
                emissive="#3b82f6"
                emissiveIntensity={0.5}
              />
            </mesh>
            <mesh position={[seg.start.x, wallHeight / 2, seg.start.z]}>
              <cylinderGeometry args={[0.04, 0.04, wallHeight, 8]} />
              <meshStandardMaterial color="#60a5fa" emissive="#3b82f6" emissiveIntensity={0.8} />
            </mesh>
            {i === segments.length - 1 && (
              <mesh position={[seg.end.x, wallHeight / 2, seg.end.z]}>
                <cylinderGeometry args={[0.04, 0.04, wallHeight, 8]} />
                <meshStandardMaterial color="#60a5fa" emissive="#3b82f6" emissiveIntensity={0.8} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}

function Inverter3D({ inv, store }: { inv: any; store: any }) {
  const pxPerMeter = store.pxPerMeter;
  const x = inv.x / pxPerMeter;
  const z = inv.y / pxPerMeter;
  
  const isPointInPolygon = (point: {x: number, y: number}, vs: {x: number, y: number}[]) => {
    let inside = false;
    for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
      const xi = vs[i].x / pxPerMeter, yi = vs[i].y / pxPerMeter;
      const xj = vs[j].x / pxPerMeter, yj = vs[j].y / pxPerMeter;
      const intersect = ((yi > point.y) !== (yj > point.y))
          && (point.x < (xj - xi) * (point.y - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  };

  const roof = store.roofs.find((r: any) => isPointInPolygon({x, y: z}, r.vertices));
  const surfaceHeight = roof ? (roof.baseHeight || 0) + (roof.height || 3) + 0.2 : -0.1;

  const w = 0.6;
  const h = 0.8;
  const d = 0.25;

  return (
    <group position={[x, surfaceHeight + h / 2, z]}>
      {/* Main Body */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.5} metalness={0.2} />
      </mesh>
      
      {/* Front Display Panel */}
      <mesh position={[0, 0.1, d / 2 + 0.001]} castShadow receiveShadow>
        <planeGeometry args={[0.2, 0.15]} />
        <meshStandardMaterial color="#0f172a" roughness={0.2} metalness={0.8} />
      </mesh>
      
      {/* LED Indicator */}
      <mesh position={[-0.05, -0.05, d / 2 + 0.002]} castShadow receiveShadow>
        <circleGeometry args={[0.01, 16]} />
        <meshStandardMaterial color="#22c55e" emissive="#22c55e" emissiveIntensity={0.8} />
      </mesh>

      {/* Side Heat Sinks */}
      <mesh position={[-w / 2 - 0.02, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.04, h - 0.1, d - 0.05]} />
        <meshStandardMaterial color="#475569" roughness={0.8} metalness={0.5} />
      </mesh>
      <mesh position={[w / 2 + 0.02, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.04, h - 0.1, d - 0.05]} />
        <meshStandardMaterial color="#475569" roughness={0.8} metalness={0.5} />
      </mesh>

      {/* Bottom Connectors */}
      <mesh position={[-0.15, -h / 2 - 0.05, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.02, 0.02, 0.1]} />
        <meshStandardMaterial color="#1e293b" />
      </mesh>
      <mesh position={[0.15, -h / 2 - 0.05, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.02, 0.02, 0.1]} />
        <meshStandardMaterial color="#1e293b" />
      </mesh>
    </group>
  );
}

function TextBlock3D({ tb, store }: { tb: any; store: any }) {
  const pxPerMeter = store.pxPerMeter;
  const cx = (tb.x + (tb.width || 100) / 2) / pxPerMeter;
  const cz = (tb.y + (tb.height || 50) / 2) / pxPerMeter;
  const w = (tb.width || 100) / pxPerMeter;
  const h = (tb.height || 50) / pxPerMeter;
  
  const isPointInPolygon = (point: {x: number, y: number}, vs: {x: number, y: number}[]) => {
    let inside = false;
    for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
      const xi = vs[i].x / pxPerMeter, yi = vs[i].y / pxPerMeter;
      const xj = vs[j].x / pxPerMeter, yj = vs[j].y / pxPerMeter;
      const intersect = ((yi > point.y) !== (yj > point.y))
          && (point.x < (xj - xi) * (point.y - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  };

  const roof = store.roofs.find((r: any) => isPointInPolygon({x: cx, y: cz}, r.vertices));
  const surfaceHeight = roof ? (roof.baseHeight || 0) + (roof.height || 3) + 0.1 : 0.05;

  const fontUrl = 'https://fonts.gstatic.com/s/roboto/v30/KFOmCnqEu92Fr1Me5WZLCzYlKw.ttf';

  return (
    <group position={[cx, surfaceHeight, cz]} rotation={[-Math.PI / 2, 0, 0]}>
      {/* Box */}
      {tb.shapeWidth > 0 && (
        <DreiLine
          points={[
            [-w / 2, -h / 2, 0],
            [w / 2, -h / 2, 0],
            [w / 2, h / 2, 0],
            [-w / 2, h / 2, 0],
            [-w / 2, -h / 2, 0],
          ]}
          color={tb.shapeColor || '#94a3b8'}
          lineWidth={tb.shapeWidth || 1}
        />
      )}
      
      {/* Text */}
      <DreiText
        position={[-w / 2 + 0.2, h / 2 - 0.2, 0.01]} // Top Left aligned
        fontSize={tb.fontSize / pxPerMeter}
        color={tb.color || '#ffffff'}
        anchorX="left"
        anchorY="top"
        font={fontUrl}
      >
        {tb.text}
      </DreiText>
    </group>
  );
}
