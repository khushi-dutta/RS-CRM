// =============================================================================
// 3D View — Three.js Scene for the Design Studio
// =============================================================================

import { useStudioStore } from '../hooks/useStudioStore';
import React, { useMemo, useState, Suspense, useRef, useEffect, useLayoutEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera, Sky, Stars, Text as DreiText, Line as DreiLine, useGLTF } from '@react-three/drei';
import { loadSatelliteImage } from '../../../utils/satellite';
import * as THREE from 'three';
import earcut from 'earcut';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { useDesignStore, MODULE_DATABASE, INVERTER_DATABASE, matchesProjectType } from '../store/designStore';

// Apply BVH globally to Three.js
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree as any;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree as any;
THREE.Mesh.prototype.raycast = acceleratedRaycast as any;
import { solarAccessColor } from '../engine/SolarAccessEngine';
import { generateMonthlySunPaths } from '../engine/SunPathEngine';
import { monthlyPoaIrradiation } from '../engine/EnergyYield';
import { generateStructure, resolveMountingConfig } from '../engine/MountingStructureEngine';
import type { StructuralMember, StructuralMaterial, StructuralAssembly, DesignSubArray } from '../store/types';
import { pointInPolygon, getMercatorMetersPerPixel, insetPolygon } from '../utils/geometry';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ThunderstormSimulationModal } from './ThunderstormSimulationModal';

// ─── PV module face texture ──────────────────────────────────────────────────
// Procedural half-cut cell grid + busbars, drawn in light greys so the
// per-instance tint colours (solar access / string colours) stay readable:
// the texture supplies cell structure, the tint supplies the data colour.
let pvTextureCache: THREE.CanvasTexture | null = null;
function getPvModuleTexture(): THREE.CanvasTexture {
  if (pvTextureCache) return pvTextureCache;
  const w = 512, h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Frame margin (brightest — reads as the aluminium frame once tinted).
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  const frame = 14;
  // Backsheet visible in the cell gaps.
  ctx.fillStyle = '#eef1f5';
  ctx.fillRect(frame, frame, w - 2 * frame, h - 2 * frame);

  const cols = 6, rows = 12, gap = 4;
  const cw = (w - 2 * frame - gap * (cols + 1)) / cols;
  const ch = (h - 2 * frame - gap * (rows + 1)) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = frame + gap + c * (cw + gap);
      const y = frame + gap + r * (ch + gap);
      // Cell body, slightly darker than the gaps.
      ctx.fillStyle = '#c3ccd7';
      ctx.fillRect(x, y, cw, ch);
      // Chamfered mono-cell corners.
      ctx.fillStyle = '#eef1f5';
      const cut = 6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + cut, y); ctx.lineTo(x, y + cut); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x + cw, y); ctx.lineTo(x + cw - cut, y); ctx.lineTo(x + cw, y + cut); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x, y + ch); ctx.lineTo(x + cut, y + ch); ctx.lineTo(x, y + ch - cut); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x + cw, y + ch); ctx.lineTo(x + cw - cut, y + ch); ctx.lineTo(x + cw, y + ch - cut); ctx.fill();
      // Fine vertical busbars.
      ctx.strokeStyle = '#dde3ea';
      ctx.lineWidth = 1.5;
      for (let b = 1; b <= 5; b++) {
        const bx = x + (cw * b) / 6;
        ctx.beginPath(); ctx.moveTo(bx, y + 1); ctx.lineTo(bx, y + ch - 1); ctx.stroke();
      }
    }
  }
  // Half-cut centre gap.
  ctx.fillStyle = '#f3f5f8';
  ctx.fillRect(frame, h / 2 - 3, w - 2 * frame, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  pvTextureCache = tex;
  return tex;
}

/**
 * Image-based lighting from a local RoomEnvironment (no network fetch), so
 * panel glass and aluminium pick up real reflections. Intensity tracks the
 * sun elevation so reflections fade out through twilight and at night.
 */
function SceneEnvironment({ store }: { store: any }) {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    return () => {
      scene.environment = null;
      envTex.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);

  const sim = store.sunSimulation;
  const elevation = sim?.enabled ? (sim.sunElevation ?? 45) : 45;
  useEffect(() => {
    scene.environmentIntensity = elevation > 0
      ? 0.25 + 0.35 * Math.min(1, elevation / 40)
      : 0.05;
  }, [scene, elevation]);

  return null;
}

function Ground3D({ lat, lng }: { lat: number; lng: number }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const store = useStudioStore();
  const { elevationMarkers, pxPerMeter } = store;
  const geometryRef = useRef<THREE.PlaneGeometry>(null);

  useEffect(() => {
    if (!lat || !lng) return;

    // 640 px at zoom 19 is the ground that `finalSize` below covers, so the picture lines up with the building.
    let active = true;
    loadSatelliteImage(lat, lng, 19, 640)
      .then((canvas) => {
        if (!active) return;
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        setTexture(tex);
      })
      .catch((e) => console.warn('Satellite ground could not be loaded', e));
    return () => { active = false; };
  }, [lat, lng]);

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
        if (dist < 0.1) { zM = em.elevationM; num = 0; den = 0; break; }
        const w = 1 / (dist * dist);
        num += em.elevationM * w;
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
      <mesh 
        rotation={[-Math.PI / 2, 0, 0]} 
        position={[0, -0.1, 0]} 
        receiveShadow
        onClick={(e) => {
          if (store.activeTool === 'component_inverter' && e.point) {
             e.stopPropagation();
             const projType = store.projectConfig?.type;
             const defaultSpec =
               INVERTER_DATABASE.find((i: any) => i.id === store.projectConfig?.defaultInverterId) ||
               INVERTER_DATABASE.find((i: any) => matchesProjectType(i, projType)) ||
               INVERTER_DATABASE[0];
               
             store.addInverter({
               id: crypto.randomUUID(),
               inverterSpecId: defaultSpec.id,
               x: e.point.x * pxPerMeter,
               y: e.point.z * pxPerMeter,
               elevation: 0,
               quantity: 1,
               strings: [],
             });
             store.setActiveTool('select');
          }
        }}
      >
        <planeGeometry ref={geometryRef} args={[finalSize, finalSize, 64, 64]} />
        {texture ? (
          // Its own key: a material that was first drawn without a picture would stay plain white
          <meshStandardMaterial key="satellite" map={texture} roughness={1} metalness={0} />
        ) : (
          <meshStandardMaterial key="plain" color="#6b7280" roughness={1} />
        )}
      </mesh>
    </group>
  );
}

const STRING_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', 
  '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', 
  '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', 
  '#ec4899', '#f43f5e'
];

export default function ThreeJSView() {
  const store = useStudioStore();
  const controlsRef = useRef<any>(null);
  const sun = store.sunSimulation;
  const hour = sun.enabled ? sun.hour + sun.minute / 60 : 12;
  const compassRef = useRef<HTMLDivElement>(null);
  const [isRaining, setIsRaining] = useState(false);

  const moduleStringColorMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!store.layers.stringing) return map;
    let globalIndex = 0;
    store.inverters.forEach(inv => {
      inv.strings.forEach(str => {
        const color = STRING_COLORS[globalIndex % STRING_COLORS.length];
        str.moduleIds.forEach(id => map.set(id, color));
        globalIndex++;
      });
    });
    return map;
  }, [store.inverters, store.layers.stringing]);

  /** Where to stand so that all roofs are in view. Without roofs, the chosen site, which is at 0,0. */
  const viewOfRoofs = () => {
    const points = store.roofs.flatMap(r => r.vertices);
    const xs = points.length ? points.map(p => p.x / store.pxPerMeter) : [0];
    const zs = points.length ? points.map(p => p.y / store.pxPerMeter) : [0];
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const z = (Math.min(...zs) + Math.max(...zs)) / 2;
    const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const away = Math.min(5, Math.max(0.6, size / 25));
    return {
      position: [x + 20 * away, 25 * away, z + 30 * away] as [number, number, number],
      target: [x, 0, z] as [number, number, number],
    };
  };
  const [startView] = useState(viewOfRoofs);

  const handleRecenter = () => {
    if (controlsRef.current) {
      const view = viewOfRoofs();
      controlsRef.current.object.position.set(...view.position);
      controlsRef.current.target.set(...view.target);
      controlsRef.current.update();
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
    return '#171717'; // Low - blue
  };

  // Only these move by themselves. Anything else is drawn when it changes, which leaves the computer free.
  const isMoving = isRaining || !!store.thunderstormSim?.enabled
    || store.obstructions.some(o => o.type === 'windmill' || o.treeModel === 'cherry');

  return (
    <div className="studio-canvas-area">
      {/* Time slider */}
      <div style={{
        position: 'absolute', bottom: 24, left: '50%', transform: 'translateX(-50%)',
        background: '#1a1d27ee', borderRadius: 12, padding: '8px 20px', zIndex: 20,
        display: 'flex', alignItems: 'center', gap: 12, whiteSpace: 'nowrap', maxWidth: 'calc(100% - 24px)', overflowX: 'auto',
        border: '1px solid #2a2d3a', color: '#94a3b8', fontSize: 12,
      }}>
        <span>6 AM</span>
        <input type="range" min={6} max={18} step={0.25} value={Math.max(6, Math.min(18, hour))}
          aria-label="Time of day"
          onChange={e => {
            const time = Number(e.target.value);
            store.setSunSimulation({ enabled: true, isPlaying: false, hour: Math.floor(time), minute: Math.round((time % 1) * 60) });
          }}
          style={{ width: 200, accentColor: '#f59e0b' }} />
        <span>6 PM</span>
        <span style={{ color: '#f59e0b', fontWeight: 600, marginRight: 8 }}>
          {`${Math.floor(hour) % 12 || 12}:${String(Math.round((hour % 1) * 60)).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`}
        </span>
        <button
          onClick={() => setIsRaining(!isRaining)}
          style={{
            background: isRaining ? '#2563eb' : '#2a2d3a',
            border: 'none',
            borderRadius: 6,
            padding: '6px 12px',
            color: '#ffffff',
            cursor: 'pointer',
            fontSize: 11,
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            transition: 'background 0.2s',
          }}
        >
          {isRaining ? 'Clear Sky ☀️' : 'Simulate Rain 🌧️'}
        </button>
        <button
          onClick={() => store.setThunderstormSim({ enabled: !store.thunderstormSim?.enabled })}
          style={{
            background: store.thunderstormSim?.enabled ? '#ef4444' : '#1e293b',
            border: store.thunderstormSim?.enabled ? '1px solid #f87171' : '1px solid #334155',
            borderRadius: 6,
            padding: '6px 12px',
            color: '#ffffff',
            cursor: 'pointer',
            fontSize: 11,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            transition: 'all 0.2s',
          }}
        >
          {store.thunderstormSim?.enabled ? 'Close Thunderstorm Lab ⛈️' : '⛈️ Thunderstorm & Uplift Lab'}
        </button>
      </div>

      {/* Recenter button */}
      <button
        onClick={handleRecenter}
        style={{
          position: 'absolute',
          top: 16,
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
            ☀ Roof Irradiance (kWh/m²/yr)
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 16, height: 16, background: '#ef4444', borderRadius: 3 }} />
              <span>Excellent (&gt;2000)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 16, height: 16, background: '#f97316', borderRadius: 3 }} />
              <span>Very Good (1700-2000)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 16, height: 16, background: '#facc15', borderRadius: 3 }} />
              <span>Good (1400-1700)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 16, height: 16, background: '#22c55e', borderRadius: 3 }} />
              <span>Moderate (1100-1400)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 16, height: 16, background: '#2563eb', borderRadius: 3 }} />
              <span>Low (&lt;1100)</span>
            </div>
          </div>
        </div>
      )}

      {/* 3D Compass rose — top left */}
      <div ref={compassRef} style={{
        position: 'absolute', top: 24, left: 24, zIndex: 30,
        width: 48, height: 48,
        background: '#1a1d27cc', backdropFilter: 'blur(8px)',
        border: '1px solid #2a2d3a', borderRadius: '50%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transform: 'rotate(var(--turn, 0rad))',
        pointerEvents: 'none',
      }}>
        <svg width="40" height="40" viewBox="0 0 40 40">
          <polygon points="20,4 17,20 20,18 23,20" fill="#ef4444" />
          <polygon points="20,36 17,20 20,22 23,20" fill="#94a3b8" />
          <line x1="4" y1="20" x2="8" y2="20" stroke="#64748b" strokeWidth="1.5" />
          <line x1="32" y1="20" x2="36" y2="20" stroke="#64748b" strokeWidth="1.5" />
          <circle cx="20" cy="20" r="2" fill="#e2e8f0" />
          <text x="20" y="3" textAnchor="middle" fontSize="7" fill="#ef4444" fontWeight="bold" style={{ transform: 'rotate(calc(-1 * var(--turn, 0rad)))', transformOrigin: '20px 3px' }}>N</text>
          <text x="20" y="40" textAnchor="middle" fontSize="7" fill="#94a3b8" style={{ transform: 'rotate(calc(-1 * var(--turn, 0rad)))', transformOrigin: '20px 40px' }}>S</text>
          <text x="1" y="23" textAnchor="middle" fontSize="7" fill="#94a3b8" style={{ transform: 'rotate(calc(-1 * var(--turn, 0rad)))', transformOrigin: '1px 23px' }}>W</text>
          <text x="39" y="23" textAnchor="middle" fontSize="7" fill="#94a3b8" style={{ transform: 'rotate(calc(-1 * var(--turn, 0rad)))', transformOrigin: '39px 23px' }}>E</text>
        </svg>
      </div>

      <Canvas shadows="soft" dpr={[1, 1.5]} frameloop={isMoving ? 'always' : 'demand'}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}>
        <Suspense fallback={null}>
          <RedrawOnChange />
          <DynamicSky store={store} isRaining={isRaining} />
          <SceneEnvironment store={store} />
          <PerspectiveCamera makeDefault fov={45} position={startView.position} />
          <OrbitControls 
            ref={controlsRef}
            target={startView.target}
            onChange={() => {
              // Straight to the page: a state change would redraw the whole scene at every step
              compassRef.current?.style.setProperty('--turn', `${controlsRef.current?.getAzimuthalAngle() ?? 0}rad`);
            }}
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
          <DynamicLighting store={store} isRaining={isRaining} />
          <SunLight store={store} />
          {(isRaining || store.thunderstormSim?.enabled) && <Rain store={store} />}
          <ThunderstormLightningEffect store={store} />

          {/* Ground */}
          <Suspense fallback={null}>
            <Ground3D lat={store.locationData?.lat || 28.6} lng={store.locationData?.lng || 77.2} />
          </Suspense>

          {/* Sun Paths - Hidden per user request */}
          {/* {store.sunSimulation?.enabled && <SunPaths3D store={store} />} */}

          {/* Roofs */}
          {store.roofs.map(roof => <Roof3D key={`${roof.id}-${roof.height}-${roof.baseHeight}-${roof.tilt}-${roof.azimuth}-${roof.parapetHeight}-${roof.parapetThickness}-${roof.setbackInside}-${roof.vertices?.length ?? 0}-${JSON.stringify(roof.vertices || [])}`} roof={roof} pxPerMeter={store.pxPerMeter} hour={hour} getIrradianceColor={getIrradianceColor} />)}

          {/* Modules */}
          {store.subArrays.map(sa => <StructureSystem3DWrapper key={sa.id} sa={sa} store={store} hour={hour} getIrradianceColor={getIrradianceColor} stringColorMap={moduleStringColorMap} controlsRef={controlsRef} />)}

          {/* Obstructions */}
          {store.obstructions.map(obs => <Obstruction3DWrapper key={obs.id} obs={obs} pxPerMeter={store.pxPerMeter} store={store} controlsRef={controlsRef} />)}

          {/* Inverters */}
          {store.inverters.map(inv => (
            <Inverter3DWrapper key={inv.id} inv={inv} store={store} controlsRef={controlsRef} />
          ))}

          {/* Strings */}
          {store.layers.stringing && (() => {
            let globalIndex = 0;
            return store.inverters.map(inv =>
              inv.strings.map((str, si) => {
                const points: THREE.Vector3[] = [];
                for (const modId of str.moduleIds) {
                  for (const sa of store.subArrays) {
                    const mod = sa.modules.find(m => m.id === modId);
                    if (mod) {
                      const roof = store.roofs.find((r: any) => r.id === sa.roofId);
                      const surfaceHeight = roof ? (roof.baseHeight || 0) + (roof.height ?? 3) + 0.25 : 0.3;
                      points.push(new THREE.Vector3(mod.x / store.pxPerMeter, surfaceHeight, mod.y / store.pxPerMeter));
                    }
                  }
                }
                const invRoof = store.roofs.find((r: any) => pointInPolygon({ x: inv.x, y: inv.y }, r.vertices));
                const invSurfaceHeight = invRoof ? (invRoof.baseHeight || 0) + (invRoof.height ?? 3) + 0.2 : 0;
                points.push(new THREE.Vector3(inv.x / store.pxPerMeter, invSurfaceHeight, inv.y / store.pxPerMeter));
                
                const lineColor = STRING_COLORS[globalIndex % STRING_COLORS.length];
                globalIndex++;

                if (points.length < 2) return null;
                return (
                  <DreiLine
                    key={`${inv.id}-s${si}`}
                    points={points}
                    color={lineColor}
                    lineWidth={2}
                  />
                );
              })
            );
          })()}

          {/* Text blocks */}
          {store.textBlocks.map(tb => (
            <TextBlock3D key={tb.id} tb={tb} store={store} />
          ))}

          {/* Camera collision prevention */}
          <CameraCollider store={store} controlsRef={controlsRef} />
        </Suspense>
      </Canvas>
      {store.thunderstormSim?.enabled && (
        <ThunderstormSimulationModal onClose={() => store.setThunderstormSim({ enabled: false })} />
      )}
    </div>
  );
}

/** The scene stands still until something changes. A few frames, as some parts are placed just after the change. */
function RedrawOnChange() {
  const invalidate = useThree(s => s.invalidate);
  useEffect(() => { invalidate(4); });
  useEffect(() => useDesignStore.subscribe(() => invalidate(4)), [invalidate]);
  return null;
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
        const buildingHeight = roof.height ?? 3;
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

/**
 * Directional "sun" light that follows the live sun-path simulation.
 * When the simulation is enabled, the light direction (and therefore the cast
 * shadows) tracks the computed sun azimuth/elevation, so dragging the time
 * slider or pressing play animates real shadows across the scene — matching
 * ARKA's interactive shading preview. Falls back to a fixed key light when the
 * simulation is off.
 */
function SunLight({ store }: { store: any }) {
  const sim = store.sunSimulation;
  const DEG = Math.PI / 180;

  const { position, intensity } = useMemo(() => {
    const dist = 120;
    if (!sim?.enabled || sim.sunElevation === undefined) {
      return { position: [30, 40, 20] as [number, number, number], intensity: 2 };
    }
    const el = Math.max(0, sim.sunElevation) * DEG;
    const az = (sim.sunAzimuth ?? 180) * DEG;
    // Three.js frame: x=east, y=up, z=south(-north). Azimuth 0=N → -z.
    const x = Math.cos(el) * Math.sin(az) * dist;
    const y = Math.max(2, Math.sin(el) * dist);
    const z = -Math.cos(el) * Math.cos(az) * dist;
    // Dim AND warm the light as the sun approaches the horizon; the actual
    // ambient/hemisphere fill for night is handled by <DynamicLighting/>.
    const intens = sim.sunElevation <= 0 ? 0 : 0.6 + 1.8 * Math.sin(el);
    return { position: [x, y, z] as [number, number, number], intensity: intens };
  }, [sim?.enabled, sim?.sunElevation, sim?.sunAzimuth, DEG]);

  // Warm the sunlight near the horizon (golden hour) and keep it white-ish high
  // in the sky. Pure visual touch so panels/buildings glow at sunrise/sunset.
  const color = useMemo(() => {
    const elev = sim?.enabled ? (sim.sunElevation ?? 90) : 90;
    if (elev <= 0) return '#ffffff';
    // 0° → deep orange, ~12° → warm, >25° → white.
    const t = Math.min(1, Math.max(0, elev / 18));
    const c = new THREE.Color('#ff7a3c').lerp(new THREE.Color('#fffaf0'), t);
    return `#${c.getHexString()}`;
  }, [sim?.enabled, sim?.sunElevation]);

  return (
    <directionalLight
      position={position}
      color={color}
      castShadow
      intensity={intensity}
      shadow-mapSize={[2048, 2048]}
      shadow-camera-left={-80}
      shadow-camera-right={80}
      shadow-camera-top={80}
      shadow-camera-bottom={-80}
      shadow-camera-near={0.5}
      shadow-camera-far={400}
      shadow-bias={-0.0005}
      shadow-normalBias={0.02}
    />
  );
}

/**
 * Convert the simulation's sun azimuth/elevation into a Three.js direction
 * vector (x=east, y=up, z=-north). Returns the *full* vector including negative
 * elevation so the sky/lighting can react to the sun being below the horizon.
 */
function sunDirectionFromSim(sim: any): THREE.Vector3 {
  const DEG = Math.PI / 180;
  const el = (sim?.enabled ? (sim.sunElevation ?? 45) : 45) * DEG;
  const az = (sim?.enabled ? (sim.sunAzimuth ?? 180) : 135) * DEG;
  return new THREE.Vector3(
    Math.cos(el) * Math.sin(az),
    Math.sin(el),
    -Math.cos(el) * Math.cos(az)
  ).normalize();
}

/**
 * Sky + atmosphere driven by the live sun position.
 *
 * During the day the @react-three/drei <Sky> (Preetham atmospheric scattering)
 * renders blue overhead and reddish-orange near the horizon automatically as
 * the sun sets. Once the sun drops below the horizon we swap to a night sky:
 * the scene background fades through dusk colours to near-black and a starfield
 * fades in, giving a believable 24-hour day/night cycle.
 */
function DynamicSky({ store, isRaining }: { store: any; isRaining: boolean }) {
  const sim = store.sunSimulation;
  const { scene } = useThree();

  const elevation = sim?.enabled ? (sim.sunElevation ?? 45) : 45;
  const sunDir = useMemo(() => sunDirectionFromSim(sim), [sim?.enabled, sim?.sunElevation, sim?.sunAzimuth]);

  // Daytime when the sun is above the horizon (with a small civil-twilight band).
  const isDay = elevation > -6;

  // Drive the scene background colour so the whole view (incl. areas outside the
  // sky dome) reflects time of day: blue day → orange dusk → black night.
  useEffect(() => {
    const day = isRaining ? new THREE.Color('#475569') : new THREE.Color('#87b9e6');     // clear daytime blue or overcast gray
    const dusk = isRaining ? new THREE.Color('#334155') : new THREE.Color('#ff6a3d');     // sunset orange-red
    const night = new THREE.Color('#05070f');    // near-black night

    let target: THREE.Color;
    if (isRaining) {
      target = elevation > -6 ? day : night;
    } else {
      if (elevation > 10) {
        target = day;
      } else if (elevation > 0) {
        // Sun low: blend from dusk orange (0°) to day blue (10°).
        target = dusk.clone().lerp(day, elevation / 10);
      } else if (elevation > -8) {
        // Twilight: dusk orange fading to night as the sun sinks below horizon.
        target = night.clone().lerp(dusk, (elevation + 8) / 8);
      } else {
        target = night;
      }
    }

    scene.background = target;
    scene.fog = new THREE.Fog(target, 120, 600);
    return () => { scene.fog = null; };
  }, [scene, elevation, isRaining]);

  return (
    <>
      {isDay ? (
        <Sky
          distance={450000}
          sunPosition={isRaining ? [0, -10, 0] : [sunDir.x, sunDir.y, sunDir.z]}
          // Hazier/redder scattering when the sun is low for a warm sunset.
          turbidity={isRaining ? 20 : (elevation < 8 ? 12 : 4)}
          rayleigh={isRaining ? 8 : (elevation < 8 ? 3 : 1)}
          mieCoefficient={isRaining ? 0.05 : 0.005}
          mieDirectionalG={0.8}
        />
      ) : (
        !isRaining && <Stars radius={300} depth={60} count={4000} factor={6} saturation={0} fade speed={0.5} />
      )}
    </>
  );
}

/**
 * Ambient + hemisphere fill light that follows time of day. Keeps daytime
 * shadows readable without washing them out, and at night drops to a faint
 * cool moonlight so the scene reads as dark but not pure black.
 */
function DynamicLighting({ store, isRaining }: { store: any; isRaining: boolean }) {
  const sim = store.sunSimulation;
  const elevation = sim?.enabled ? (sim.sunElevation ?? 45) : 45;

  const { ambient, skyColor, groundColor, hemiIntensity } = useMemo(() => {
    if (isRaining) {
      if (elevation > -0.5) {
        // Day rain: overcast gray
        return { ambient: 0.25, skyColor: '#7f8c9d', groundColor: '#334155', hemiIntensity: 0.2 };
      } else {
        // Night rain: dark stormy blue-gray
        return { ambient: 0.12, skyColor: '#0f172a', groundColor: '#020617', hemiIntensity: 0.15 };
      }
    }

    if (elevation > 10) {
      return { ambient: 0.4, skyColor: '#bfe3ff', groundColor: '#8a8170', hemiIntensity: 0.5 };
    }
    if (elevation > 0) {
      // Golden hour: warm, lower fill.
      const t = elevation / 10;
      return {
        ambient: 0.25 + 0.15 * t,
        skyColor: '#ffd9b3',
        groundColor: '#6b5b4a',
        hemiIntensity: 0.3 + 0.2 * t,
      };
    }
    if (elevation > -8) {
      // Twilight fading toward night.
      const t = (elevation + 8) / 8; // 1 at horizon → 0 at -8°
      return {
        ambient: 0.2 + 0.05 * t,
        skyColor: '#2d3748',
        groundColor: '#1a202c',
        hemiIntensity: 0.25 + 0.05 * t,
      };
    }
    // Night: faint cool moonlight, but keeping the model readable.
    return { ambient: 0.2, skyColor: '#1e293b', groundColor: '#0f172a', hemiIntensity: 0.25 };
  }, [elevation, isRaining]);

  return (
    <>
      <ambientLight intensity={ambient} />
      <hemisphereLight color={skyColor} groundColor={groundColor} intensity={hemiIntensity} />
    </>
  );
}

// ─── Rain Particle System ──────────────────────────────────────────────────────

function Rain({ store }: { store?: any }) {
  const count = 12000;
  const pointsRef = useRef<THREE.Points>(null!);

  // Create initial positions and velocities
  const [positions, velocities] = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const vels = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      // Spread across a 120x120 area, up to 60m height
      pos[i * 3] = (Math.random() - 0.5) * 120;     // X
      pos[i * 3 + 1] = Math.random() * 60;         // Y
      pos[i * 3 + 2] = (Math.random() - 0.5) * 120; // Z
      vels[i] = 20 + Math.random() * 15;            // speed: 20m/s to 35m/s
    }
    return [pos, vels];
  }, []);

  useFrame((state, delta) => {
    if (!pointsRef.current) return;
    const geo = pointsRef.current.geometry;
    const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;

    // We want to limit delta to avoid giant jumps on tab unfocus
    const dt = Math.min(delta, 0.1);

    const sim = store?.thunderstormSim;
    const windSpeed = (sim && sim.enabled) ? sim.windSpeedMs : 5;
    const rainMult = (sim && sim.enabled) ? Math.max(0.6, sim.rainfallRateMmHr / 35) : 1;
    const driftX = windSpeed * 0.7 * dt;

    for (let i = 0; i < count; i++) {
      // Fall down
      arr[i * 3 + 1] -= velocities[i] * rainMult * dt;
      // Slanted wind-driven rain drift
      arr[i * 3] += driftX;

      // Reset when it goes below the ground (Y < 0)
      if (arr[i * 3 + 1] < 0) {
        arr[i * 3] = (Math.random() - 0.5) * 120;
        arr[i * 3 + 1] = 60 + Math.random() * 5; // Start slightly above the top
        arr[i * 3 + 2] = (Math.random() - 0.5) * 120;
      }
    }
    posAttr.needsUpdate = true;
  });

  // Create a texture for realistic rain drop (a small vertical line)
  const rainTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 32;
    const ctx = canvas.getContext('2d')!;
    // Draw a vertical gradient line
    const grad = ctx.createLinearGradient(8, 0, 8, 32);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.05)');
    grad.addColorStop(0.5, 'rgba(156, 186, 214, 0.7)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.1)');
    ctx.fillStyle = grad;
    ctx.fillRect(7, 0, 2, 32);
    const tex = new THREE.CanvasTexture(canvas);
    return tex;
  }, []);

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[positions, 3]}
        />
      </bufferGeometry>
      <pointsMaterial
        map={rainTexture}
        size={0.8}
        transparent
        opacity={0.65}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

function ThunderstormLightningEffect({ store }: { store: any }) {
  const [flashIntensity, setFlashIntensity] = useState(0);
  const sim = store.thunderstormSim;

  useFrame((_state, delta) => {
    if (!sim || !sim.enabled) {
      if (flashIntensity > 0) setFlashIntensity(0);
      return;
    }
    // Random lightning strike flashes during severe storm
    if (Math.random() < 0.015 && sim.windSpeedMs > 20) {
      setFlashIntensity(6 + Math.random() * 8);
    } else if (flashIntensity > 0) {
      setFlashIntensity((prev) => Math.max(0, prev - delta * 22));
    }
  });

  if (flashIntensity <= 0) return null;
  return <directionalLight position={[20, 70, -15]} intensity={flashIntensity} color="#e0f2fe" />;
}

function ThunderstormAnimatedArray({ sa, store, children }: { sa: DesignSubArray; store: any; children: React.ReactNode }) {
  const groupRef = useRef<THREE.Group>(null!);
  const timeRef = useRef<number>(0);

  const critVb = store.thunderstormSim?.criticalWindSpeedMs ?? Infinity;

  // Compute deterministic, realistic broken structural geometry when anchors pull out or shear under critical wind lift
  const brokenPose = useMemo(() => {
    let s = 0;
    for (let i = 0; i < sa.id.length; i++) s += sa.id.charCodeAt(i) * (i + 1);
    const r1 = Math.sin(s * 12.9898) * 43758.5453 - Math.floor(Math.sin(s * 12.9898) * 43758.5453);
    const r2 = Math.sin(s * 78.233) * 43758.5453 - Math.floor(Math.sin(s * 78.233) * 43758.5453);
    const r3 = Math.sin(s * 93.111) * 43758.5453 - Math.floor(Math.sin(s * 93.111) * 43758.5453);

    // When structural hold-down capacity is exceeded (broken structures):
    // 1. One edge pops where anchors sheared, while the base collapses/rests on the roof deck.
    // 2. The mounting frame twists & buckles permanently along X (~10° to ~24°) and Z (~6° to ~16°).
    // 3. The table is dislodged/dragged sideways along the roof surface (~0.3m to ~0.8m) without floating up to the clouds.
    const tiltSignX = r1 > 0.5 ? 1 : -1;
    const tiltSignZ = r2 > 0.5 ? 1 : -1;

    const rotX = tiltSignX * (0.18 + r1 * 0.24);
    const rotZ = tiltSignZ * (0.12 + r2 * 0.16);
    const rotY = (r3 - 0.5) * 0.32;

    const driftX = (r1 - 0.5) * 1.4;
    const liftY = 0.08 + r2 * 0.28; // One side popped up where bolts sheared off, resting buckled on roof deck
    const driftZ = (r3 - 0.5) * 1.6;

    return { driftX, liftY, driftZ, rotX, rotY, rotZ };
  }, [sa.id]);

  useFrame((_state, delta) => {
    if (!groupRef.current) return;
    const sim = store.thunderstormSim;
    if (!sim || !sim.enabled) {
      groupRef.current.position.set(0, 0, 0);
      groupRef.current.rotation.set(0, 0, 0);
      return;
    }

    const dt = Math.min(delta, 0.1);
    timeRef.current += dt;

    if (sim.windSpeedMs >= critVb) {
      // Just show broken structures — buckled, twisted, and collapsed right on the roof where anchors failed.
      // No floating or flying away into the sky!
      groupRef.current.position.set(brokenPose.driftX, brokenPose.liftY, brokenPose.driftZ);
      groupRef.current.rotation.set(brokenPose.rotX, brokenPose.rotY, brokenPose.rotZ);
    } else if (sim.windSpeedMs >= critVb * 0.8) {
      // Pre-failure structural buffeting / vibration under high wind gusts right before bolt pullout
      const shakeMag = ((sim.windSpeedMs / critVb) - 0.8) * 0.35;
      const vy = Math.abs(Math.sin(timeRef.current * 45)) * shakeMag;
      const rx = Math.cos(timeRef.current * 35) * shakeMag * 0.15;
      groupRef.current.position.set(0, vy, 0);
      groupRef.current.rotation.set(rx, 0, 0);
    } else {
      groupRef.current.position.set(0, 0, 0);
      groupRef.current.rotation.set(0, 0, 0);
    }
  });

  return <group ref={groupRef}>{children}</group>;
}

export function SunPaths3D({ store }: { store: any }) {
  const paths = useMemo(() => {
    const lat = store.locationData?.lat || 28.6;
    const lng = store.locationData?.lng || 77.2;
    return generateMonthlySunPaths(lat, lng);
  }, [store.locationData]);

  // Extract Summer (June - index 5), Winter (Dec - index 11), Equinox (March - index 2)
  const renderPaths = [
    { name: 'Summer Solstice', data: paths[5], color: '#ef4444' }, // Red
    { name: 'Equinox', data: paths[2], color: '#facc15' }, // Yellow
    { name: 'Winter Solstice', data: paths[11], color: '#f8fafc' } // Blue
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

  const store = useStudioStore();
  const isSelected = store.selectedIds.includes(roof.id);
  
  // Use the roof's color from the store, with irradiance overlay
  const baseRoofColor = roof.color || '#171717';
  const roofColor = getIrradianceColor(baseRoofColor, hour);
  const buildingHeight = roof.height ?? 3; // Building wall height in meters
  const roofThickness = 0.2; // Roof slab thickness
  const baseHeight = roof.baseHeight || 0;

  // Create custom extruded geometry using earcut
  
    const roofTiltRad = (roof.tilt || 0) * Math.PI / 180;
    const roofAzimuthRad = (roof.azimuth || 180) * Math.PI / 180;
    const getZOffset = (x: number, y: number) => {
      if (roofTiltRad === 0) return 0;
      const run = x * Math.sin(roofAzimuthRad) - y * Math.cos(roofAzimuthRad);
      return run * Math.tan(roofTiltRad);
    };

    const createExtrusion = (depth: number, baseZOffset: number = 0, applyTiltBase: boolean = false, applyTiltTop: boolean = false) => {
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
      
      // Base vertices (Y=baseZOffset)
      for(let i=0; i<localPts.length; i++) {
        const zOff = applyTiltBase ? getZOffset(localPts[i].x, localPts[i].y) : 0;
        vertices.push(localPts[i].x, baseZOffset + zOff, localPts[i].y);
      }
      // Top vertices (Y=depth+baseZOffset)
      for(let i=0; i<localPts.length; i++) {
        const zOff = applyTiltTop ? getZOffset(localPts[i].x, localPts[i].y) : 0;
        vertices.push(localPts[i].x, baseZOffset + depth + zOff, localPts[i].y);
      }
      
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
  const wallData = useMemo(() => createExtrusion(buildingHeight, 0, false, true), [roof.vertices, pxPerMeter, buildingHeight, roof.tilt, roof.azimuth]);

  // Create roof slab (using earcut for stable triangulation)
  const roofData = useMemo(() => createExtrusion(roofThickness, buildingHeight, true, true), [roof.vertices, pxPerMeter, roofThickness, buildingHeight, roof.tilt, roof.azimuth]);

  // Generate Irradiance Heatmap Texture (roof surface).
  // Flat orientation-based irradiance colour for this roof — available
  // INSTANTLY on toggle (no async grid needed). Annual plane-of-array
  // irradiation for the roof's tilt/azimuth + site climate, mapped onto an
  // absolute kWh/m²/yr flux ramp. This guarantees the irradiance map always
  // shows something the moment it's enabled.
  const roofIrradianceFlux = useMemo(() => {
    const lat = store.locationData?.lat ?? store.latitude ?? 28.6;
    const monthlyClearness = store.weatherData.monthlyClearness ?? undefined;
    const annual = monthlyPoaIrradiation(lat, roof.tilt || 0, roof.azimuth || 180, monthlyClearness)
      .reduce((s, v) => s + v, 0);
    return annual; // kWh/m²/year
  }, [roof.tilt, roof.azimuth, store.locationData, store.latitude, store.weatherData.monthlyClearness]);

  const fluxToColor = (kwh: number) => {
    const SCALE_MIN = 600, SCALE_MAX = 2200;
    const t = Math.max(0, Math.min(1, (kwh - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)));
    const stops = [
      [37, 99, 235], [14, 165, 233], [34, 197, 94],
      [250, 204, 21], [249, 115, 22], [239, 68, 68],
    ];
    const seg = t * (stops.length - 1);
    const i = Math.min(Math.floor(seg), stops.length - 2);
    const f = seg - i;
    const [r1, g1, b1] = stops[i];
    const [r2, g2, b2] = stops[i + 1];
    return `rgb(${Math.round(r1 + (r2 - r1) * f)},${Math.round(g1 + (g2 - g1) * f)},${Math.round(b1 + (b2 - b1) * f)})`;
  };

  const irradianceOn = store.irradianceMap.enabled || store.showIrradianceMap;
  // Flat fill applied to the roof the instant the map is toggled.
  const flatIrradianceColor = irradianceOn ? fluxToColor(roofIrradianceFlux) : null;

  // Detailed per-cell heatmap (overlaid when the shading grid has been computed).
  // Shows TRUE plane-of-array irradiance in kWh/m²/year:
  //   per-cell irradiance = annual clear-sky POA × that cell's solar-access.
  const heatmapTexture = useMemo(() => {
    const heatmapData = store.roofHeatmaps?.[roof.id];
    if (!heatmapData || (!store.solarAccessRun && !store.irradianceMap.enabled && !store.showIrradianceMap)) return null;

    const { minX, minY, width, height } = roofData.bounds;
    const res = 4; // 4 pixels per meter (0.25m resolution)

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(width * res));
    canvas.height = Math.max(1, Math.ceil(height * res));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Annual unshaded plane-of-array irradiation for this roof's orientation.
    const annualPoa = roofIrradianceFlux; // kWh/m²/year

    const irradianceColor = (kwh: number) => fluxToColor(kwh).replace('rgb(', 'rgba(').replace(')', ',0.85)');

    // Base fill (gaps between samples).
    ctx.fillStyle = 'rgba(100, 116, 139, 0.5)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    Object.values(heatmapData).forEach((data: any) => {
      const localX = data.x - center.x;
      const localY = data.y - center.y;
      const px = Math.floor(((localX - minX) / width) * canvas.width);
      const py = Math.floor(((localY - minY) / height) * canvas.height);

      // solarAccess is 0..1; relativeIrradiance is 0..100 (same thing here).
      const access = data.solarAccess ?? (data.relativeIrradiance ?? 0) / 100;
      const cellIrradiance = annualPoa * access; // kWh/m²/year

      ctx.fillStyle = irradianceColor(cellIrradiance);
      const cellSizePx = Math.ceil((0.5 / width) * canvas.width);
      ctx.fillRect(px, py, cellSizePx, cellSizePx);
    });

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    return tex;
  }, [store.roofHeatmaps, roof.id, roofIrradianceFlux, store.solarAccessRun, store.irradianceMap.enabled, store.showIrradianceMap, roofData.bounds, center]);

  return (
    <group position={[center.x, 0, center.y]}>
      {/* Building walls or Carport/Bike Shelter columns */}
      {(roof.structureType === 'carport' || roof.structureType === 'bike_shelter') ? (
        <group position={[0, 0, 0]}>
          {(() => {
            const isBike = roof.structureType === 'bike_shelter';
            const radius = isBike ? 0.08 : 0.14;
            const h = baseHeight + buildingHeight;
            const steelColor = isBike ? "#475569" : "#1e293b";
            const maxSpan = isBike ? 3.5 : 5.0; // meters between pillars
            const pillars: { x: number; z: number; h: number }[] = [];
            const beams: { mid: THREE.Vector3; len: number; q: THREE.Quaternion }[] = [];

            const n = roof.vertices.length;
            for (let i = 0; i < n; i++) {
              const v1 = roof.vertices[i];
              const v2 = roof.vertices[(i + 1) % n];
              const p1x = (v1.x / pxPerMeter) - center.x;
              const p1z = (v1.y / pxPerMeter) - center.y;
              const p2x = (v2.x / pxPerMeter) - center.x;
              const p2z = (v2.y / pxPerMeter) - center.y;
              
              const h1 = h + getZOffset(p1x, p1z);
              const h2 = h + getZOffset(p2x, p2z);
              
              pillars.push({ x: p1x, z: p1z, h: h1 });

              const start3D = new THREE.Vector3(p1x, h1 - (isBike ? 0.06 : 0.12), p1z);
              const end3D = new THREE.Vector3(p2x, h2 - (isBike ? 0.06 : 0.12), p2z);
              const len = start3D.distanceTo(end3D);
              const mid = new THREE.Vector3().addVectors(start3D, end3D).multiplyScalar(0.5);
              const dir = new THREE.Vector3().subVectors(end3D, start3D).normalize();
              const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
              beams.push({ mid, len, q });

              const dist2D = Math.hypot(p2x - p1x, p2z - p1z);
              const bays = Math.floor(dist2D / maxSpan);
              if (bays > 0) {
                const step = 1 / (bays + 1);
                for (let j = 1; j <= bays; j++) {
                  const interpX = p1x + (p2x - p1x) * (j * step);
                  const interpZ = p1z + (p2z - p1z) * (j * step);
                  const interpH = h + getZOffset(interpX, interpZ);
                  pillars.push({ x: interpX, z: interpZ, h: interpH });
                }
              }
            }

            return (
              <>
                {/* Support Columns & Concrete Foundations */}
                {pillars.map((p, idx) => (
                  <group key={`pillar-grp-${idx}`} position={[p.x, 0, p.z]}>
                    {/* Concrete Pedestal / Footing */}
                    <mesh position={[0, 0.15, 0]} castShadow receiveShadow>
                      <cylinderGeometry args={[radius * 2.2, radius * 2.5, 0.3, 16]} />
                      <meshStandardMaterial color="#94a3b8" roughness={0.9} />
                    </mesh>
                    {/* Steel Pillar */}
                    <mesh position={[0, p.h / 2, 0]} castShadow receiveShadow>
                      <cylinderGeometry args={[radius, radius, p.h, 16]} />
                      <meshStandardMaterial color={steelColor} metalness={0.8} roughness={0.25} />
                    </mesh>
                  </group>
                ))}

                {/* Horizontal / Tilted Steel Under-beams */}
                {beams.map((b, idx) => (
                  <mesh key={`beam-${idx}`} position={[b.mid.x, b.mid.y, b.mid.z]} quaternion={[b.q.x, b.q.y, b.q.z, b.q.w]} castShadow>
                    <boxGeometry args={[isBike ? 0.1 : 0.2, isBike ? 0.12 : 0.24, b.len]} />
                    <meshStandardMaterial color={steelColor} metalness={0.8} roughness={0.25} />
                  </mesh>
                ))}
              </>
            );
          })()}
        </group>
      ) : (
        <group position={[0, baseHeight, 0]}>
          <mesh 
            geometry={wallData.geo} 
            castShadow 
            receiveShadow
            onClick={(e) => { 
              e.stopPropagation(); 

              if (store.activeTool === 'component_inverter' && e.point) {
                const projType = store.projectConfig?.type;
                const defaultSpec =
                  INVERTER_DATABASE.find((i: any) => i.id === store.projectConfig?.defaultInverterId) ||
                  INVERTER_DATABASE.find((i: any) => matchesProjectType(i, projType)) ||
                  INVERTER_DATABASE[0];

                const mount = computeWallMount(roof, e.point, store.pxPerMeter);
                if (mount) {
                  store.addInverter({
                    id: crypto.randomUUID(),
                    inverterSpecId: defaultSpec.id,
                    x: mount.x,
                    y: mount.y,
                    elevation: mount.elevation,
                    rotation: mount.rotation,
                    mountType: 'wall',
                    roofId: roof.id,
                    wallIndex: mount.wallIndex,
                    quantity: 1,
                    strings: [],
                  });
                  store.setActiveTool('select');
                }
                return;
              }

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
      )}

      {/* Roof surface - positioned on top of walls */}
      <group position={[0, baseHeight, 0]}>
        <mesh 
          geometry={roofData.geo} 
          castShadow 
          receiveShadow
          onClick={(e) => { 
            e.stopPropagation(); 
            
            if (store.activeTool === 'component_inverter' && e.point) {
               const projType = store.projectConfig?.type;
               const defaultSpec =
                 INVERTER_DATABASE.find((i: any) => i.id === store.projectConfig?.defaultInverterId) ||
                 INVERTER_DATABASE.find((i: any) => matchesProjectType(i, projType)) ||
                 INVERTER_DATABASE[0];

               // Attach to the nearest wall (clicks usually land on the roof,
               // so snap them onto the closest wall face instead of lying flat).
               const mount = computeWallMount(roof, e.point, store.pxPerMeter);
               if (mount) {
                 store.addInverter({
                   id: crypto.randomUUID(),
                   inverterSpecId: defaultSpec.id,
                   x: mount.x,
                   y: mount.y,
                   elevation: mount.elevation,
                   rotation: mount.rotation,
                   mountType: 'wall',
                   roofId: roof.id,
                   wallIndex: mount.wallIndex,
                   quantity: 1,
                   strings: [],
                 });
                 store.setActiveTool('select');
               }
               return;
            }

            store.selectObjects([roof.id], 'roof'); 
            
            // Set diagnostic point
            if (e.point) {
              store.setDiagnosticPoint({ x: e.point.x, y: e.point.y, z: e.point.z, roofId: roof.id });
            }
          }}
        >
          <meshStandardMaterial 
            color={irradianceOn ? (heatmapTexture ? '#ffffff' : (flatIrradianceColor || roofColor)) : (isSelected ? '#fbbf24' : roofColor)} 
            map={irradianceOn ? (heatmapTexture || undefined) : undefined}
            emissive={irradianceOn ? (flatIrradianceColor || '#000000') : '#000000'}
            emissiveMap={irradianceOn ? (heatmapTexture || undefined) : undefined}
            emissiveIntensity={irradianceOn ? 0.9 : 0}
            roughness={0.6}
            metalness={0.2}
            side={THREE.DoubleSide}
          />
        </mesh>
        
        {/* Roof edge lines */}
        <lineSegments geometry={new THREE.EdgesGeometry(roofData.geo)}>
          <lineBasicMaterial color={isSelected ? '#fbbf24' : '#171717'} />
        </lineSegments>
      </group>

      {/* Parapet walls (if any) */}
      {(roof.parapetHeight || 0) > 0 && (() => {
        const pOut = roof.setbackOutside ?? 0.1;
        const parapetPts = pOut > 0 ? insetPolygon(roof.vertices, pOut * pxPerMeter) : roof.vertices;
        if (parapetPts.length < 3) return null;
        
        return (
        <group position={[0, baseHeight + buildingHeight + roofThickness, 0]}>
          {parapetPts.map((v1: any, i: number) => {
            const v2 = parapetPts[(i + 1) % parapetPts.length];
            const p1 = new THREE.Vector3(v1.x / pxPerMeter - center.x, 0, v1.y / pxPerMeter - center.y);
            const p2 = new THREE.Vector3(v2.x / pxPerMeter - center.x, 0, v2.y / pxPerMeter - center.y);
            
            const y1 = getZOffset(p1.x, p1.z);
            const y2 = getZOffset(p2.x, p2.z);
            const midY = (y1 + y2) / 2;
            
            const p13d = new THREE.Vector3(p1.x, y1, p1.z);
            const p23d = new THREE.Vector3(p2.x, y2, p2.z);
            
            const dir3d = p23d.clone().sub(p13d);
            const len3d = dir3d.length();
            const mid = p1.clone().add(p2).multiplyScalar(0.5);
            
            const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir3d.clone().normalize());
            const euler = new THREE.Euler().setFromQuaternion(quaternion);

            const parapetHeight = roof.parapetHeight;
            const parapetThickness = roof.parapetThickness ?? 0.2; 
            const copingThickness = 0.05;
            const copingWidth = parapetThickness + 0.1;

            return (
              <group key={`parapet-${i}`} position={[mid.x, midY, mid.z]} rotation={euler}>
                {/* Main Wall */}
                <mesh position={[0, parapetHeight / 2, 0]} castShadow receiveShadow
                  onClick={(e) => {
                    if (store.activeTool === 'component_inverter' && e.point) {
                      e.stopPropagation();
                      const projType = store.projectConfig?.type;
                      const defaultSpec =
                        INVERTER_DATABASE.find((i: any) => i.id === store.projectConfig?.defaultInverterId) ||
                        INVERTER_DATABASE.find((i: any) => matchesProjectType(i, projType)) ||
                        INVERTER_DATABASE[0];
                      const mount = computeWallMount(roof, e.point, store.pxPerMeter);
                      if (mount) {
                        store.addInverter({
                          id: crypto.randomUUID(),
                          inverterSpecId: defaultSpec.id,
                          x: mount.x,
                          y: mount.y,
                          elevation: mount.elevation,
                          rotation: mount.rotation,
                          mountType: 'wall',
                          roofId: roof.id,
                          wallIndex: mount.wallIndex,
                          quantity: 1,
                          strings: [],
                        });
                        store.setActiveTool('select');
                      }
                    }
                  }}
                >
                  <boxGeometry args={[len3d + parapetThickness, parapetHeight, parapetThickness]} />
                  <meshStandardMaterial color="#f1f5f9" roughness={0.9} />
                </mesh>
                {/* Coping Cap */}
                <mesh position={[0, parapetHeight + copingThickness / 2, 0]} castShadow receiveShadow>
                  <boxGeometry args={[len3d + copingWidth, copingThickness, copingWidth]} />
                  <meshStandardMaterial color="#94a3b8" roughness={0.7} />
                </mesh>
              </group>
            );
          })}
        </group>
        );
      })()}
    </group>
  );
}

function StructureSystem3DWrapper({ sa, store, hour, getIrradianceColor, stringColorMap, controlsRef }: { sa: DesignSubArray; store: any; hour: number; getIrradianceColor: (color: string, hour: number) => string; stringColorMap?: Map<string, string>; controlsRef: any }) {
  const isSelected = store.selectedIds.includes(sa.id);
  const dragRef = useRef<THREE.Group>(null);
  const pxPerMeter = store.pxPerMeter;

  if (!sa.modules || sa.modules.length === 0) return null;
  const cx = sa.modules.reduce((sum: number, m: any) => sum + m.x, 0) / Math.max(1, sa.modules.length) / pxPerMeter;
  const cy = sa.modules.reduce((sum: number, m: any) => sum + m.y, 0) / Math.max(1, sa.modules.length) / pxPerMeter;

  const [isDragging, setIsDragging] = useState(false);
  const [dragPos, setDragPos] = useState<THREE.Vector3 | null>(null);
  const { camera, raycaster } = useThree();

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

  const currentPt = dragPos ? {x: dragPos.x, y: dragPos.z} : {x: cx, y: cy};
  const activeRoof = store.roofs.find((r: any) => isPointInPolygon(currentPt, r.vertices));
  const surfaceHeight = activeRoof ? (activeRoof.baseHeight || 0) + (activeRoof.height ?? 3) + 0.2 : -0.1;

  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -surfaceHeight), [surfaceHeight]);
  const dragOffset = isDragging && dragPos ? new THREE.Vector3(dragPos.x - cx, 0, dragPos.z - cy) : new THREE.Vector3(0,0,0);

  return (
    <>
      <group 
        ref={dragRef}
        position={dragOffset}
        onClick={(e) => {
          if (store.activeTool === 'select' && !isDragging) {
            e.stopPropagation();
            store.selectObjects([sa.id], 'subarray');
          }
        }}
        onPointerOver={(e) => {
          if (store.activeTool === 'select') {
            e.stopPropagation();
            document.body.style.cursor = 'grab';
          }
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'default';
        }}
        onPointerDown={(e) => {
           if (store.activeTool === 'select' && isSelected) {
              e.stopPropagation();
              (e.target as Element).setPointerCapture(e.pointerId);
              setIsDragging(true);
              setDragPos(new THREE.Vector3(cx, 0, cy));
              if (controlsRef.current) controlsRef.current.enabled = false;
              document.body.style.cursor = 'grabbing';
           }
        }}
        onPointerMove={(e) => {
           if (isDragging) {
              e.stopPropagation();
              raycaster.setFromCamera(e.pointer, camera);
              const target = new THREE.Vector3();
              raycaster.ray.intersectPlane(plane, target);
              setDragPos(target);
           }
        }}
        onPointerUp={(e) => {
           if (isDragging) {
              e.stopPropagation();
              (e.target as Element).releasePointerCapture(e.pointerId);
              setIsDragging(false);
              document.body.style.cursor = 'grab';
              if (controlsRef.current) controlsRef.current.enabled = true;
              
              if (dragPos) {
                 const dx = (dragPos.x - cx) * pxPerMeter;
                 const dy = (dragPos.z - cy) * pxPerMeter;
                 if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
                    store.updateSubArray(sa.id, {
                       modules: sa.modules.map((m: any) => ({ ...m, x: m.x + dx, y: m.y + dy }))
                    });
                 }
                 setDragPos(null);
              }
           }
        }}
      >
        <ThunderstormAnimatedArray sa={sa} store={store}>
          <StructureSystem3D 
            key={`${sa.id}-${sa.tableRows}-${sa.tableCols}-${sa.rowSpacing}-${sa.tableSpacing}-${sa.tilt}-${sa.azimuth}-${sa.mountHeight}-${sa.structureType}-${sa.templateType}-${sa.modules?.length ?? 0}`} 
            sa={sa} store={store} hour={hour} getIrradianceColor={getIrradianceColor} stringColorMap={stringColorMap} 
          />
        </ThunderstormAnimatedArray>
      </group>

      {isDragging && dragPos && activeRoof && (
        <DimensionLines3D 
          pxPerMeter={pxPerMeter} 
          dragPos={new THREE.Vector3(dragPos.x, surfaceHeight, dragPos.z)} 
          vertices={activeRoof.vertices} 
          elevation={surfaceHeight} 
        />
      )}
    </>
  );
}

function StructureSystem3D({ sa, store, stringColorMap }: { sa: DesignSubArray; store: any; hour: number; getIrradianceColor: (color: string, hour: number) => string; stringColorMap?: Map<string, string> }) {
  const spec = MODULE_DATABASE.find((m: any) => m.id === sa.moduleSpecId);
  if (!spec) return null;

  let pw = spec.widthMm / 1000;
  let ph = spec.lengthMm / 1000;
  if (sa.orientation === 'landscape') [pw, ph] = [ph, pw];

  // Find the roof this subarray belongs to
  const roof = store.roofs.find((r: any) => r.id === sa.roofId);
  if (!roof || !roof.vertices || !sa.modules || sa.modules.length === 0) return null;
  
  const roofHeight = (roof.baseHeight || 0) + (roof.height ?? 3) + 0.2;
  const mountingConfig = resolveMountingConfig(sa);

  // Convert tilt and azimuth to radians
  const structureTilt = mountingConfig.structureType === 'east_west' ? (mountingConfig.ewTiltDeg ?? 10) : (mountingConfig.tilt || 0);
  const tiltRad = structureTilt * Math.PI / 180;
  const azimuthRad = (mountingConfig.azimuth || 180) * Math.PI / 180;
  const panelTiltRad = mountingConfig.structureType === 'sat_single_axis' || mountingConfig.structureType === 'east_west' ? 0 : tiltRad;

  
    const roofCenter = useMemo(() => {
      const pts = roof.vertices.map((v: any) => ({ x: v.x / store.pxPerMeter, y: v.y / store.pxPerMeter }));
      return {
        x: pts.reduce((sum: number, p: any) => sum + p.x, 0) / pts.length,
        y: pts.reduce((sum: number, p: any) => sum + p.y, 0) / pts.length
      };
    }, [roof.vertices, store.pxPerMeter]);
    
    const roofTiltRad = (roof.tilt || 0) * Math.PI / 180;
    const roofAzimuthRad = (roof.azimuth || 180) * Math.PI / 180;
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
    siteLat: store.locationData?.lat ?? store.projectOrigin?.lat ?? store.latitude,
    siteLng: store.locationData?.lng ?? store.projectOrigin?.lng,
  }), [sa, spec, store.pxPerMeter, roofHeight, store.locationData, store.projectOrigin, store.latitude]);

  const adjustedAssembly: StructuralAssembly = useMemo(() => {
    if (roof.structureType === 'carport' || roof.structureType === 'bike_shelter') {
      return assembly;
    }
    const isRooftop = roofHeight > 0.5;
    const getZOff = (x: number, z: number) => {
      if (!roofTiltRad || roofTiltRad === 0 || !roofCenter) return 0;
      const localX = x - roofCenter.x;
      const localY = z - roofCenter.y;
      const run = localX * Math.sin(roofAzimuthRad) - localY * Math.cos(roofAzimuthRad);
      return run * Math.tan(roofTiltRad);
    };

    const members = assembly.members.map(m => {
      const start = [...m.start] as [number, number, number];
      const end = [...m.end] as [number, number, number];
      const startZOff = getZOff(start[0], start[2]);
      const endZOff = getZOff(end[0], end[2]);

      let startY = start[1] + startZOff;
      let endY = end[1] + endZOff;

      if (isRooftop) {
        const surfaceStart = roofHeight + startZOff;
        const surfaceEnd = roofHeight + endZOff;
        if (startY < surfaceStart - 0.01) startY = surfaceStart;
        if (endY < surfaceEnd - 0.01) endY = surfaceEnd;
      }

      return { ...m, start: [start[0], startY, start[2]] as [number, number, number], end: [end[0], endY, end[2]] as [number, number, number] };
    });

    const foundations = assembly.foundations.map(f => {
      const zOff = getZOff(f.positionX, f.positionZ);
      return {
        ...f,
        elevationM: (f.elevationM ?? roofHeight) + zOff,
      };
    });

    return { ...assembly, members, foundations };
  }, [assembly, roof.structureType, roofHeight, roofTiltRad, roofAzimuthRad, roofCenter]);

  const panelRef = useRef<THREE.InstancedMesh>(null);
  const panelSeats = useMemo(() => buildPanelSeatMap(sa, store.pxPerMeter, ph, roofHeight, mountingConfig.groundClearanceM, tiltRad, mountingConfig.railSectionH / 1000, mountingConfig.structureType, roofTiltRad, roofAzimuthRad, roofCenter), [sa, store.pxPerMeter, ph, roofHeight, mountingConfig.groundClearanceM, mountingConfig.railSectionH, mountingConfig.structureType, tiltRad, roofTiltRad, roofAzimuthRad, roofCenter]);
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
      
      // Determine color.
      // Panels always represent SOLAR ACCESS (shading %). The irradiance map is
      // a separate roof-surface overlay, so we don't recolour panels for it.
      const saPct = store.solarAccess[mod.id];
      // Deep navy default so untinted modules read as real mono cells; data
      // tints (solar access / stringing) override it with legend colours.
      let colorStr = '#24405e';
      if (store.solarAccessRun && saPct !== undefined) {
        colorStr = solarAccessColor(saPct);
      } else if (store.layers.stringing && stringColorMap && stringColorMap.has(mod.id)) {
        colorStr = stringColorMap.get(mod.id)!;
      }
      
      colorObj.set(colorStr);
      panelRef.current!.setColorAt(i, colorObj);
    });
    
    panelRef.current.instanceMatrix.needsUpdate = true;
    if (panelRef.current.instanceColor) panelRef.current.instanceColor.needsUpdate = true;
  }, [sa.modules, roofHeight, azimuthRad, store.pxPerMeter, store.solarAccess, store.solarAccessRun, stringColorMap, store.layers.stringing, panelSeats, eastWestTilts, mountingConfig.groundClearanceM]);

  return (
    <group>
      <instancedMesh ref={panelRef} args={[undefined, undefined, sa.modules.length]} geometry={panelGeo} castShadow receiveShadow frustumCulled={false}>
        {/* Dielectric glass-over-cells: the cell-grid map is modulated by the
            per-instance tint, so data colours keep their legend meaning. */}
        <meshPhysicalMaterial
          map={getPvModuleTexture()}
          metalness={0.15}
          roughness={0.3}
          clearcoat={1}
          clearcoatRoughness={0.12}
        />
      </instancedMesh>
      <StructureMemberInstances assembly={adjustedAssembly} structureType={mountingConfig.structureType} roofStructureType={roof.structureType} />
      {(roof.structureType !== 'carport' && roof.structureType !== 'bike_shelter') && (
        <Foundations3D foundations={adjustedAssembly.foundations} />
      )}
    </group>
  );
}

function StructureMemberInstances({ assembly, structureType, roofStructureType }: { assembly: StructuralAssembly; structureType?: string; roofStructureType?: string }) {
  const isCanopy = roofStructureType === 'carport' || roofStructureType === 'bike_shelter';
  const staticMembers = assembly.members.filter(m => {
    if (isCanopy && m.type === 'column') return false; // Hide individual ground poles under open canopies
    return !(structureType === 'sat_single_axis' && ['torque_tube', 'bearing', 'drive_unit'].includes(m.type));
  });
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
  roofTiltRad: number,
  roofAzimuthRad: number,
  roofCenter: {x: number, y: number}): Map<string, number> {
  const seats = new Map<string, number>();
  if (!subArray.modules) return seats;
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
      let roofZOffset = 0;
      if (roofTiltRad !== 0) {
        const localX = (module.x / pxPerMeter) - roofCenter.x;
        const localY = (module.y / pxPerMeter) - roofCenter.y;
        const run = localX * Math.sin(roofAzimuthRad) - localY * Math.cos(roofAzimuthRad);
        roofZOffset = run * Math.tan(roofTiltRad);
      }

      if (structureType === 'sat_single_axis') {
        seats.set(module.id, trackerSeatY + roofZOffset);
        return;
      }

      const localZ = localZs[i];

      if (structureType === 'ballasted_roof') {
        // Ballasted modules are tilted like elevated roof
        const supportPlaneY = roofHeight + roofZOffset + groundClearanceM + (localZ + tableHeight / 2) * Math.sin(tiltRad);
        seats.set(module.id, supportPlaneY + railTopOffset);
        return;
      }

      if (structureType === 'east_west') {
        seats.set(module.id, eastWestRidgeY + roofZOffset - Math.abs(localZ) * Math.sin(tiltRad) + railTopOffset);
        return;
      }

      const supportPlaneY = roofHeight + roofZOffset + groundClearanceM + (localZ + tableHeight / 2) * Math.sin(tiltRad);
      seats.set(module.id, supportPlaneY + railTopOffset);
    });
  }

  return seats;
}

function buildEastWestPanelTiltMap(subArray: DesignSubArray, pxPerMeter: number, tiltRad: number): Map<string, number> {
  const tilts = new Map<string, number>();
  if (!subArray.modules) return tilts;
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
    <instancedMesh ref={ref} args={[undefined, undefined, members.length]} castShadow receiveShadow frustumCulled={false}>
      {profile === 'round'
        ? <cylinderGeometry args={[0.5, 0.5, 1, type === 'torque_tube' ? 32 : 18]} />
        : <boxGeometry args={[1, 1, 1]} />}
      <meshStandardMaterial {...materialProps(material)} />
    </instancedMesh>
  );
}

type Foundation = StructuralAssembly['foundations'][number];

/** One part of a footing. Parts with the same look are drawn together, in a single go. */
interface FootingPart {
  look: string;
  shape: 'box' | 'cylinder' | 'bolt' | 'ring';
  color: string;
  metalness: number;
  roughness: number;
  position: [number, number, number];
  scale: [number, number, number];
}

const FOOTING_SHAPES: Record<FootingPart['shape'], THREE.BufferGeometry> = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cylinder: new THREE.CylinderGeometry(1, 1, 1, 16),
  bolt: new THREE.CylinderGeometry(1, 1, 1, 8),
  ring: new THREE.TorusGeometry(1, 0.06, 6, 20).rotateX(Math.PI / 2),
};

function footingParts(foundation: Foundation): FootingPart[] {
  const baseY = foundation.elevationM ?? 0;
  const isRooftop = baseY > 0.5;
  const depth = Math.max(foundation.depthM, 0.05);
  const w = foundation.widthM;
  const { positionX: x, positionZ: z } = foundation;
  const part = (
    shape: FootingPart['shape'], color: string, metalness: number, roughness: number,
    position: [number, number, number], scale: [number, number, number],
  ): FootingPart => ({ look: `${shape}:${color}:${metalness}:${roughness}`, shape, color, metalness, roughness, position, scale });

  if (foundation.type === 'ballast') {
    return [
      part('box', '#a3a3a3', 0, 0.95, [x, baseY + 0.09, z], [w * 1.05, 0.18, w * 0.5]),
      part('box', '#71717a', 0.35, 0.45, [x, baseY + 0.195, z], [w * 0.65, 0.03, w * 0.32]),
    ];
  }

  if (foundation.type === 'l_foot' || foundation.type === 'roof_hook') {
    return [
      part('box', '#cbd5e1', 0.7, 0.22, [x, baseY + 0.025, z], [w, 0.05, w * 0.58]),
      part('box', '#e2e8f0', 0.75, 0.2, [x, baseY + 0.11, z - w * 0.18], [w * 0.24, 0.18, 0.035]),
      part('bolt', '#262626', 0.9, 0.2, [x + w * 0.28, baseY + 0.058, z + w * 0.18], [0.018, 0.012, 0.018]),
      part('bolt', '#262626', 0.9, 0.2, [x - w * 0.28, baseY + 0.058, z + w * 0.18], [0.018, 0.012, 0.018]),
    ];
  }

  // On rooftops, pedestals sit cleanly ON TOP of the roof surface instead of plunging underground/inside the room
  const pedestalH = Math.min(depth, 0.25);
  const isConcrete = foundation.type === 'rcc_footing';
  return [
    part('cylinder', isConcrete ? '#8b8f98' : '#404040', isConcrete ? 0 : 0.55, 0.72,
      [x, isRooftop ? baseY + pedestalH / 2 : baseY - depth / 2, z], [w / 2, isRooftop ? pedestalH : depth, w / 2]),
    ...(foundation.type === 'screw_pile' && !isRooftop ? [0.35, 0.6, 0.85] : []).map(offset =>
      part('ring', '#64748b', 0.65, 0.35, [x, baseY - offset, z], [w * 0.32, w * 0.32, w * 0.32])),
    part('box', '#64748b', 0.65, 0.32, [x, isRooftop ? baseY + pedestalH + 0.025 : baseY + 0.025, z], [w * 1.15, 0.05, w * 1.15]),
  ];
}

function Foundations3D({ foundations }: { foundations: Foundation[] }) {
  const groups = useMemo(() => {
    const map = new Map<string, FootingPart[]>();
    for (const part of foundations.flatMap(footingParts)) {
      const group = map.get(part.look);
      if (group) group.push(part);
      else map.set(part.look, [part]);
    }
    return [...map];
  }, [foundations]);
  return <>{groups.map(([look, parts]) => <FootingBatch key={`${look}:${parts.length}`} parts={parts} />)}</>;
}

function FootingBatch({ parts }: { parts: FootingPart[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const { shape, color, metalness, roughness } = parts[0];
  useLayoutEffect(() => {
    if (!ref.current) return;
    const dummy = new THREE.Object3D();
    parts.forEach((part, i) => {
      dummy.position.set(...part.position);
      dummy.scale.set(...part.scale);
      dummy.updateMatrix();
      ref.current!.setMatrixAt(i, dummy.matrix);
    });
    ref.current.instanceMatrix.needsUpdate = true;
  }, [parts]);
  return (
    // The shapes are shared, so they must not be thrown away with this mesh
    <instancedMesh ref={ref} args={[FOOTING_SHAPES[shape], undefined, parts.length]} dispose={null} castShadow receiveShadow frustumCulled={false}>
      <meshStandardMaterial color={color} metalness={metalness} roughness={roughness} />
    </instancedMesh>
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
const leafMatCherry = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, side: THREE.DoubleSide });


function CherryPetals({ cR, cH, tH }: { cR: number, cH: number, tH: number }) {
  const count = 1500;
  const meshRef = useRef<THREE.InstancedMesh>(null);
  
  const particles = useMemo(() => {
    const arr = [];
    for (let i = 0; i < count; i++) {
      const isGround = Math.random() < 0.75; // 75% start on the ground
      
      const angle = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * cR * 1.8;
      
      let initialY = 0;
      let state = 'falling';
      let rotX = Math.random() * Math.PI;
      let rotZ = Math.random() * Math.PI;
      
      if (isGround) {
        initialY = 0.05 + Math.random() * 0.02;
        state = 'ground';
        rotX = Math.PI / 2 + (Math.random() - 0.5) * 0.2;
        rotZ = (Math.random() - 0.5) * 0.2;
      } else {
        initialY = tH * 0.2 + Math.random() * (tH * 0.8 + cH * 0.4);
      }

      arr.push({
        pos: new THREE.Vector3(
          Math.cos(angle) * r,
          initialY,
          Math.sin(angle) * r
        ),
        speed: 0.5 + Math.random() * 1.0,
        wobble: Math.random() * Math.PI * 2,
        wobbleSpeed: 1 + Math.random() * 2,
        rotX: rotX,
        rotY: Math.random() * Math.PI,
        rotZ: rotZ,
        state: state,
        groundTime: Math.random() * 5, // stagger respawns
        maxGroundTime: 8 + Math.random() * 20, // stay on ground longer
      });
    }
    return arr;
  }, [cR, cH, tH]);

  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const s = useMemo(() => new THREE.Vector3(0.08, 0.08, 0.08), []);

  useFrame((_state, delta) => {
    if (!meshRef.current) return;
    particles.forEach((p, i) => {
      if (p.state === 'falling') {
        p.pos.y -= p.speed * delta;
        p.wobble += p.wobbleSpeed * delta;
        p.pos.x += Math.sin(p.wobble) * delta * 0.5;
        p.pos.z += Math.cos(p.wobble) * delta * 0.5;
        
        p.rotX += delta * 2;
        p.rotY += delta * 1.5;
        
        if (p.pos.y < 0.05) {
          p.pos.y = 0.05 + Math.random() * 0.02; // slight variation to prevent z-fighting
          p.state = 'ground';
          p.groundTime = 0;
          p.rotX = Math.PI / 2 + (Math.random() - 0.5) * 0.2; // roughly flat
          p.rotZ = (Math.random() - 0.5) * 0.2;
        }
      } else {
        p.groundTime += delta;
        if (p.groundTime > p.maxGroundTime) {
          p.state = 'falling';
          p.pos.y = tH * 0.2 + Math.random() * (tH * 0.8 + cH * 0.4);
          p.pos.x = (Math.random() - 0.5) * cR * 1.5;
          p.pos.z = (Math.random() - 0.5) * cR * 1.5;
        }
      }
      
      q.setFromEuler(new THREE.Euler(p.rotX, p.rotY, p.rotZ));
      m.compose(p.pos, q, s);
      meshRef.current!.setMatrixAt(i, m);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[sharedLeafGeo, undefined, count]}>
      <meshStandardMaterial color="#ffb7c5" side={THREE.DoubleSide} roughness={0.6} />
    </instancedMesh>
  );
}

function ProceduralTree3D({ tH, cH, cR, type }: { tH: number, cH: number, cR: number, type: string }) {
  const leafCount = type === 'pine' ? 10000 : type === 'ficus' ? 5500 : type === 'cherry' ? 6000 : 4000;
  
  const { leaves, colors, branches } = useMemo(() => {
    const branchesData = [];
    branchesData.push({ start: [0, 0, 0], end: [0, tH, 0], radius: Math.max(0.1, cR * 0.08) });
    if (type === 'pine') {
       branchesData.push({ start: [0, tH, 0], end: [0, tH + cH, 0], radius: Math.max(0.05, cR * 0.04) });
    }
    const branchTips = [];
    
    let numMainBranches = 8;
    if (type === 'pine') numMainBranches = 80;
    if (type === 'acacia') numMainBranches = 10;
    if (type === 'cherry') numMainBranches = 10;
    if (type === 'ficus') numMainBranches = 10;
    
    for (let i = 0; i < numMainBranches; i++) {
      let startY, angle, length, endY, endX, endZ;
      
      if (type === 'pine') {
         // Conical distribution along the central leader, leaving bare trunk at bottom
         startY = tH * 0.7 + (i / numMainBranches) * (tH * 0.3 + cH * 0.95);
         angle = i * Math.PI * 2.39996 + Math.random() * 0.5; // Golden spiral
         const heightRatio = Math.max(0, (startY - tH * 0.7) / (tH * 0.3 + cH * 0.95));
         length = cR * (1 - heightRatio) * (0.8 + Math.random() * 0.4);
         endY = startY - length * (0.05 + Math.random() * 0.15); // branches slope gently downwards
      } else if (type === 'acacia') {
         // Spreading from lower down the trunk
         startY = tH * (0.2 + Math.random() * 0.3);
         angle = (i / numMainBranches) * Math.PI * 2 + Math.random();
         length = cR * (0.4 + Math.random() * 0.3); // First branch segment goes halfway out
         endY = tH * 0.8 + Math.random() * (cH * 0.2); // First segment ends before canopy top
      } else if (type === 'ficus') {
         // Branches stay tightly inside the spherical crown
         startY = tH * (0.6 + Math.random() * 0.3); // Reaching up into the sphere
         angle = (i / numMainBranches) * Math.PI * 2 + Math.random();
         length = cR * (0.4 + Math.random() * 0.3);
         endY = startY + cH * (0.2 + Math.random() * 0.3);
      } else {
         // Oak (and Cherry default) - Exact original logic
         startY = tH * (0.3 + Math.random() * 0.7);
         angle = (i / numMainBranches) * Math.PI * 2 + Math.random();
         length = cR * (0.5 + Math.random() * 0.5);
         endY = startY + cH * (0.2 + Math.random() * 0.6);
      }
      
      endX = Math.cos(angle) * length;
      endZ = Math.sin(angle) * length;
      
      branchesData.push({ start: [0, startY, 0], end: [endX, endY, endZ], radius: cR * 0.04 });
      branchTips.push([endX, endY, endZ]);
      if (type === 'pine') {
          // Fill main branch with needles
          branchTips.push([endX * 0.33, startY + (endY - startY) * 0.33, endZ * 0.33]);
          branchTips.push([endX * 0.66, startY + (endY - startY) * 0.66, endZ * 0.66]);
      }
      
      // Sub-branches
      const subCount = type === 'pine' ? 1 : (type === 'acacia' ? 4 : 2);
      for (let j = 0; j < subCount; j++) {
        const subLen = type === 'acacia' ? cR * (0.5 + Math.random() * 0.6) : length * 0.5;
        const subAngle = angle + (Math.random() - 0.5) * (type === 'acacia' ? 2.0 : 1.5);
        const subEndX = endX + Math.cos(subAngle) * subLen;
        let subEndY = endY + cH * (type === 'pine' ? (Math.random() * 0.05 - 0.05) : (type === 'acacia' ? 0.3 + Math.random() * 0.2 : 0.1 + Math.random() * 0.3));
        if (type === 'acacia') subEndY = Math.min(subEndY, tH + cH * 0.4); // flat canopy top
        const subEndZ = endZ + Math.sin(subAngle) * subLen;
        
        branchesData.push({ start: [endX, endY, endZ], end: [subEndX, subEndY, subEndZ], radius: cR * 0.02 });
        branchTips.push([subEndX, subEndY, subEndZ]);
        if (type === 'pine') {
            branchTips.push([endX + (subEndX - endX)*0.5, endY + (subEndY - endY)*0.5, endZ + (subEndZ - endZ)*0.5]);
        }
      }
    }

    const matrices = new Float32Array(leafCount * 16);
    const cols = new Float32Array(leafCount * 3);
    const colorObj = new THREE.Color();
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    
    // Base colors matching standard trees
    let baseColor = new THREE.Color('#447522');
    let highlightColor = new THREE.Color('#68a832');
    let darkColor = new THREE.Color('#23450c');
    
    if (type === 'pine') {
       baseColor = new THREE.Color('#295c32'); highlightColor = new THREE.Color('#388246'); darkColor = new THREE.Color('#13361a');
    } else if (type === 'acacia') {
       baseColor = new THREE.Color('#788c42'); highlightColor = new THREE.Color('#98b054'); darkColor = new THREE.Color('#4a5c21');
    } else if (type === 'ficus') {
       baseColor = new THREE.Color('#387a2a'); highlightColor = new THREE.Color('#55a842'); darkColor = new THREE.Color('#1b4512');
    } else if (type === 'cherry') {
       baseColor = new THREE.Color('#ffb7c5'); highlightColor = new THREE.Color('#ffffff'); darkColor = new THREE.Color('#e07a93');
    }
    
    for (let i = 0; i < leafCount; i++) {
      const tip = branchTips[Math.floor(Math.random() * branchTips.length)];
      let tx = tip[0], ty = tip[1], tz = tip[2];
      
      let dx = 0, dy = 0, dz = 0;
      
      if (type === 'pine') {
         // Dense needles clustered closely around the branch
         dx = (Math.random() - 0.5) * cR * 0.4;
         dz = (Math.random() - 0.5) * cR * 0.4;
         dy = (Math.random() - 0.5) * cH * 0.15; 
         const dist = Math.sqrt(dx*dx/(cR*cR) + dz*dz/(cR*cR));
         if (dist > 0.2) { dx *= 0.2/dist; dz *= 0.2/dist; }
      } else if (type === 'ficus') {
         const u = Math.random();
         const v = Math.random();
         const theta = u * 2.0 * Math.PI;
         const phi = Math.acos(2.0 * v - 1.0);
         const r = cR * Math.cbrt(Math.random());
         
         // Spherical coordinates (Y is up)
         dx = r * Math.sin(phi) * Math.cos(theta);
         dy = r * Math.cos(phi) * (cH/cR); // Scale Y by height
         dz = r * Math.sin(phi) * Math.sin(theta);
         
         // Subtle flat bottom instead of a harsh laser cut
         const bottomEdge = -cH * 0.15;
         if (dy < bottomEdge) {
            const excess = Math.abs(dy - bottomEdge);
            dy = bottomEdge - excess * 0.3; // Compress vertical drop heavily below the edge
         }
         
         tx = 0;
         ty = tH + cH * 0.4; // Center of crown sits above trunk
         tz = 0;
      } else if (type === 'acacia') {
         // Flat disc-like clusters
         const angle = Math.random() * Math.PI * 2;
         const rad = Math.random() * cR * 0.9; // Widen the clusters slightly
         dx = Math.cos(angle) * rad;
         dz = Math.sin(angle) * rad;
         dy = (Math.random() - 0.5) * cH * 0.15; // Very thin vertically
      } else { // oak (and cherry default) - exact original logic
         dx = (Math.random() - 0.5) * cR * 1.5;
         dy = (Math.random() - 0.5) * cH * 0.8;
         dz = (Math.random() - 0.5) * cR * 1.5;
         const dist = Math.sqrt(dx*dx/(cR*cR) + dy*dy/(cH*cH) + dz*dz/(cR*cR));
         if (dist > 1) { 
           dx /= dist; dy /= dist; dz /= dist; 
         }
      }
      
      pos.set(tx + dx, ty + dy, tz + dz);
      q.setFromEuler(new THREE.Euler(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI));
      const scaleVal = 0.12 + Math.random() * 0.18;
      s.set(scaleVal, scaleVal, scaleVal);
      m.compose(pos, q, s);
      m.toArray(matrices, i * 16);
      
      const colorMix = Math.random();
      if (colorMix < 0.25) colorObj.copy(darkColor).lerp(baseColor, Math.random());
      else if (colorMix > 0.75) colorObj.copy(baseColor).lerp(highlightColor, Math.random());
      else colorObj.copy(baseColor).lerp(new THREE.Color(type === 'pine' ? '#215c32' : type === 'cherry' ? '#ff8da1' : '#578c31'), Math.random());
      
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
      <instancedMesh ref={leafRef} args={[sharedLeafGeo, type === 'pine' ? leafMatPine : type === 'cherry' ? leafMatCherry : leafMatOak, leafCount]} castShadow receiveShadow frustumCulled={false} />
      {type === 'cherry' && <CherryPetals cR={cR} cH={cH} tH={tH} />}
    </group>
  );
}

function ProceduralCar3D() {
  return (
    <group>
      {/* Chassis Bottom / Underbody */}
      <mesh position={[0, 0.4, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.8, 0.4, 4.4]} />
        <meshStandardMaterial color="#1e3a8a" metalness={0.7} roughness={0.3} />
      </mesh>
      {/* Main Body */}
      <mesh position={[0, 0.7, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.85, 0.5, 4.2]} />
        <meshStandardMaterial color="#2563eb" metalness={0.8} roughness={0.2} />
      </mesh>
      {/* Cabin / Roof */}
      <mesh position={[0, 1.25, -0.1]} castShadow receiveShadow>
        <boxGeometry args={[1.6, 0.65, 2.5]} />
        <meshStandardMaterial color="#1e293b" metalness={0.9} roughness={0.1} />
      </mesh>
      {/* Windshield Glass */}
      <mesh position={[0, 1.25, 1.18]} rotation={[0.4, 0, 0]}>
        <boxGeometry args={[1.5, 0.65, 0.05]} />
        <meshPhysicalMaterial color="#38bdf8" transmission={0.6} opacity={0.8} transparent roughness={0.1} />
      </mesh>
      {/* Rear Window Glass */}
      <mesh position={[0, 1.25, -1.38]} rotation={[-0.4, 0, 0]}>
        <boxGeometry args={[1.5, 0.6, 0.05]} />
        <meshPhysicalMaterial color="#38bdf8" transmission={0.6} opacity={0.8} transparent roughness={0.1} />
      </mesh>
      {/* 4 Wheels */}
      {[[-0.9, 0.35, 1.3], [0.9, 0.35, 1.3], [-0.9, 0.35, -1.3], [0.9, 0.35, -1.3]].map(([wx, wy, wz], idx) => (
        <group key={`wheel-${idx}`} position={[wx, wy, wz]} rotation={[0, 0, Math.PI / 2]}>
          {/* Tire */}
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[0.35, 0.35, 0.25, 24]} />
            <meshStandardMaterial color="#0f172a" roughness={0.9} />
          </mesh>
          {/* Alloy Wheel Rim */}
          <mesh position={[idx % 2 === 0 ? -0.05 : 0.05, 0, 0]}>
            <cylinderGeometry args={[0.22, 0.22, 0.26, 16]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.9} roughness={0.2} />
          </mesh>
        </group>
      ))}
      {/* Headlights */}
      <mesh position={[-0.6, 0.75, 2.11]}>
        <boxGeometry args={[0.3, 0.15, 0.05]} />
        <meshBasicMaterial color="#fef08a" />
      </mesh>
      <mesh position={[0.6, 0.75, 2.11]}>
        <boxGeometry args={[0.3, 0.15, 0.05]} />
        <meshBasicMaterial color="#fef08a" />
      </mesh>
      {/* Taillights */}
      <mesh position={[-0.6, 0.75, -2.11]}>
        <boxGeometry args={[0.35, 0.12, 0.05]} />
        <meshBasicMaterial color="#ef4444" />
      </mesh>
      <mesh position={[0.6, 0.75, -2.11]}>
        <boxGeometry args={[0.35, 0.12, 0.05]} />
        <meshBasicMaterial color="#ef4444" />
      </mesh>
    </group>
  );
}

class Safe3DWrapper extends React.Component<{ fallback: React.ReactNode; children: React.ReactNode }, { hasError: boolean }> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function GLTFCarModel() {
  const { scene } = useGLTF('/car/car.glb');
  const { cloned, xOffset, yOffset, zOffset } = useMemo(() => {
    const s = scene.clone();
    s.traverse((node: any) => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });
    
    // Scale SUV to realistic dimensions (~5m length)
    s.scale.set(0.35, 0.35, 0.35);
    s.rotation.set(0, Math.PI / 2, 0);
    s.updateMatrixWorld(true);
    
    // Recompute bounding box after scale & rotation to find exact floor level (minY) and center
    const box = new THREE.Box3().setFromObject(s);
    const center = box.getCenter(new THREE.Vector3());
    const minY = box.min.y !== Infinity ? box.min.y : 0;
    
    return { 
      cloned: s, 
      xOffset: -center.x, 
      yOffset: -minY, 
      zOffset: -center.z 
    };
  }, [scene]);

  return (
    <group position={[xOffset, yOffset, zOffset]}>
      <primitive object={cloned} />
    </group>
  );
}

function Car3D() {
  return (
    <Safe3DWrapper fallback={<ProceduralCar3D />}>
      <Suspense fallback={<ProceduralCar3D />}>
        <GLTFCarModel />
      </Suspense>
    </Safe3DWrapper>
  );
}

function ProceduralMotorbike3D() {
  return (
    <group>
      {/* Wheels */}
      {[[-0.75, 0.35, 0], [0.75, 0.35, 0]].map(([wx, wy, wz], idx) => (
        <group key={`moto-wheel-${idx}`} position={[wx, wy, wz]} rotation={[0, 0, 0]}>
          <mesh castShadow receiveShadow>
            <torusGeometry args={[0.35, 0.06, 12, 24]} />
            <meshStandardMaterial color="#0f172a" roughness={0.9} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.22, 0.22, 0.1, 16]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.8} roughness={0.2} />
          </mesh>
        </group>
      ))}
      {/* Engine & Lower Body */}
      <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.8, 0.35, 0.35]} />
        <meshStandardMaterial color="#334155" metalness={0.9} roughness={0.3} />
      </mesh>
      {/* Fuel Tank & Fairing */}
      <mesh position={[0.15, 0.75, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.65, 0.3, 0.4]} />
        <meshStandardMaterial color="#dc2626" metalness={0.7} roughness={0.2} />
      </mesh>
      {/* Seat */}
      <mesh position={[-0.35, 0.75, 0]} castShadow>
        <boxGeometry args={[0.6, 0.12, 0.3]} />
        <meshStandardMaterial color="#1e293b" roughness={0.8} />
      </mesh>
      {/* Front Forks & Handlebars */}
      <mesh position={[0.65, 0.75, 0]} rotation={[0, 0, -0.3]} castShadow>
        <cylinderGeometry args={[0.025, 0.025, 0.8, 8]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.8} />
      </mesh>
      <mesh position={[0.6, 1.05, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.018, 0.018, 0.65, 8]} />
        <meshStandardMaterial color="#0f172a" />
      </mesh>
      {/* Headlight */}
      <mesh position={[0.85, 0.85, 0]}>
        <boxGeometry args={[0.1, 0.18, 0.2]} />
        <meshBasicMaterial color="#fef08a" />
      </mesh>
    </group>
  );
}

function GLTFMotorbikeModel() {
  const { scene } = useGLTF('/motocycle/motor.glb');
  const { cloned, xOffset, yOffset, zOffset } = useMemo(() => {
    const s = scene.clone();
    s.traverse((node: any) => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });
    
    // Rotate bike to face forward
    s.rotation.set(0, Math.PI / 2, 0);
    s.updateMatrixWorld(true);
    
    // Measure native dimensions of model
    const rawBox = new THREE.Box3().setFromObject(s);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    const maxDim = Math.max(rawSize.x, rawSize.z);
    
    // Scale motorbike so its length is exactly 2.0 meters (standard realistic motorcycle length)
    const targetLength = 2.0;
    const scaleFactor = (maxDim > 0.01) ? (targetLength / maxDim) : 0.35;
    s.scale.set(scaleFactor, scaleFactor, scaleFactor);
    s.updateMatrixWorld(true);
    
    // Recompute bounding box after scale & rotation to find exact floor level (minY) and center
    const box = new THREE.Box3().setFromObject(s);
    const center = box.getCenter(new THREE.Vector3());
    const minY = box.min.y !== Infinity ? box.min.y : 0;
    
    return { 
      cloned: s, 
      xOffset: -center.x, 
      yOffset: -minY, 
      zOffset: -center.z 
    };
  }, [scene]);

  return (
    <group position={[xOffset, yOffset, zOffset]}>
      <primitive object={cloned} />
    </group>
  );
}

function Motorbike3D() {
  return (
    <Safe3DWrapper fallback={<ProceduralMotorbike3D />}>
      <Suspense fallback={<ProceduralMotorbike3D />}>
        <GLTFMotorbikeModel />
      </Suspense>
    </Safe3DWrapper>
  );
}

function Obstruction3DWrapper({ obs, pxPerMeter, store, controlsRef }: { obs: any; pxPerMeter: number; store: any; controlsRef: any }) {
  const isSelected = store.selectedIds.includes(obs.id);
  const dragRef = useRef<THREE.Group>(null);
  
  let cx = 0, cy = 0;
  if (obs.center) {
    cx = obs.center.x / pxPerMeter;
    cy = obs.center.y / pxPerMeter;
  } else if (obs.vertices && obs.vertices.length > 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    obs.vertices.forEach((v: any) => {
      minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
      minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
    });
    cx = (minX + maxX) / 2 / pxPerMeter;
    cy = (minY + maxY) / 2 / pxPerMeter;
  }

  const [isDragging, setIsDragging] = useState(false);
  const [dragPos, setDragPos] = useState<THREE.Vector3 | null>(null);
  const { camera, raycaster } = useThree();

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

  const currentPt = dragPos ? {x: dragPos.x, y: dragPos.z} : {x: cx, y: cy};
  const activeRoof = store.roofs.find((r: any) => isPointInPolygon(currentPt, r.vertices));
  const surfaceHeight = activeRoof ? (activeRoof.baseHeight || 0) + (activeRoof.height ?? 3) + 0.2 : -0.1;

  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -surfaceHeight), [surfaceHeight]);
  const dragOffset = isDragging && dragPos ? new THREE.Vector3(dragPos.x - cx, 0, dragPos.z - cy) : new THREE.Vector3(0,0,0);

  return (
    <>
      <group 
        ref={dragRef}
        position={dragOffset}
        onClick={(e) => {
          if (store.activeTool === 'select' && !isDragging) {
            e.stopPropagation();
            store.selectObjects([obs.id], 'obstruction');
          }
        }}
        onPointerOver={(e) => {
          if (store.activeTool === 'select') {
            e.stopPropagation();
            document.body.style.cursor = obs.type === 'elevated' ? 'pointer' : 'grab';
          }
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'default';
        }}
        onPointerDown={(e) => {
           if (store.activeTool === 'select' && isSelected && obs.type !== 'elevated') {
              e.stopPropagation();
              (e.target as Element).setPointerCapture(e.pointerId);
              setIsDragging(true);
              setDragPos(new THREE.Vector3(cx, 0, cy));
              if (controlsRef.current) controlsRef.current.enabled = false;
              document.body.style.cursor = 'grabbing';
           }
        }}
        onPointerMove={(e) => {
           if (isDragging) {
              e.stopPropagation();
              raycaster.setFromCamera(e.pointer, camera);
              const target = new THREE.Vector3();
              raycaster.ray.intersectPlane(plane, target);
              setDragPos(target);
           }
        }}
        onPointerUp={(e) => {
           if (isDragging) {
              e.stopPropagation();
              (e.target as Element).releasePointerCapture(e.pointerId);
              setIsDragging(false);
              document.body.style.cursor = 'grab';
              if (controlsRef.current) controlsRef.current.enabled = true;
              
              if (dragPos) {
                 const dx = (dragPos.x - cx) * pxPerMeter;
                 const dy = (dragPos.z - cy) * pxPerMeter;
                 if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
                    if (obs.center) {
                       store.updateObstruction(obs.id, {
                          center: { x: obs.center.x + dx, y: obs.center.y + dy }
                       });
                    } else if (obs.vertices) {
                       store.updateObstruction(obs.id, {
                          vertices: obs.vertices.map((v: any) => ({ x: v.x + dx, y: v.y + dy }))
                       });
                    }
                 }
                 setDragPos(null);
              }
           }
        }}
      >
        <Obstruction3D key={`${obs.id}-${obs.height}-${obs.width}-${obs.length}-${obs.radius}-${obs.azimuth}-${obs.trunkHeight}-${obs.crownHeight}-${obs.crownRadius}-${obs.treeModel}-${obs.vertices?.length ?? 0}-${JSON.stringify(obs.vertices || [])}`} obs={obs} pxPerMeter={pxPerMeter} store={store} />
      </group>

      {isDragging && dragPos && activeRoof && (
        <DimensionLines3D 
          pxPerMeter={pxPerMeter} 
          dragPos={new THREE.Vector3(dragPos.x, surfaceHeight, dragPos.z)} 
          vertices={activeRoof.vertices} 
          elevation={surfaceHeight} 
        />
      )}
    </>
  );
}

function Obstruction3D({ obs, pxPerMeter, store }: { obs: any; pxPerMeter: number; store: any }) {
  // Find the roof this obstruction belongs to
  const roof = store.roofs.find((r: any) => r.id === obs.roofId);
  const roofHeight = roof ? (roof.baseHeight || 0) + (roof.height ?? 3) : -0.1;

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

  const getObsPos = (): [number, number, number] => {
    if (obs.center) return [obs.center.x / pxPerMeter, roofHeight, obs.center.y / pxPerMeter];
    if (obs.vertices && obs.vertices.length > 0) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      obs.vertices.forEach((v: any) => {
        minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
        minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
      });
      return [(minX + maxX) / 2 / pxPerMeter, roofHeight, (minY + maxY) / 2 / pxPerMeter];
    }
    return [0, roofHeight, 0];
  };

  if ((obs.type === 'car' || obs.type === 'suv') && (obs.center || (obs.vertices && obs.vertices.length > 0))) {
    const rot = ((obs.azimuth || 0) * Math.PI) / 180;
    const scaleX = (obs.width || 2.0) / 2.0;
    const scaleY = (obs.height || 1.6) / 1.6;
    const scaleZ = (obs.length || obs.radius || 4.5) / 4.5;
    return (
      <group position={getObsPos()} rotation={[0, rot, 0]} scale={[scaleX, scaleY, scaleZ]}>
        <Car3D />
      </group>
    );
  }

  if (obs.type === 'motorcycle' && (obs.center || (obs.vertices && obs.vertices.length > 0))) {
    const rot = ((obs.azimuth || 0) * Math.PI) / 180;
    const scaleX = (obs.width || 0.8) / 0.8;
    const scaleY = (obs.height || 1.2) / 1.2;
    const scaleZ = (obs.length || obs.radius || 2.0) / 2.0;
    return (
      <group position={getObsPos()} rotation={[0, rot, 0]} scale={[scaleX, scaleY, scaleZ]}>
        <Motorbike3D />
      </group>
    );
  }


  if (obs.type === 'handrail' && obs.vertices && obs.vertices.length >= 2) {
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
  if (obs.type === 'light' && obs.center) return <StreetLight3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} store={store} />;
  if (obs.type === 'building' && obs.vertices && obs.vertices.length >= 3) return <GenericExtrusion3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} color="#d1d5db" roughness={0.9} />;
  if (obs.type === 'road' && obs.vertices && obs.vertices.length >= 3) return <Road3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'door' && obs.vertices && obs.vertices.length >= 3) return <Door3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'gate' && obs.vertices && obs.vertices.length >= 3) {
    if (obs.gateType === 'panel_door') return <Door3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
    return <Gate3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  }
  if (obs.type === 'window' && obs.vertices && obs.vertices.length >= 3) return <Window3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'elevated' && obs.vertices && obs.vertices.length >= 3) return <GenericExtrusion3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} color="#9ca3af" metalness={0.4} roughness={0.6} />;
  if (obs.type === 'other' && obs.vertices && obs.vertices.length >= 3) return <GenericExtrusion3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} color="#9ca3af" roughness={0.7} />;
  if (obs.type === 'solar_wh' && obs.vertices && obs.vertices.length >= 3) return <SolarWH3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'ladder' && obs.vertices && obs.vertices.length >= 2) return <Ladder3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'walkway' && obs.vertices && obs.vertices.length >= 3) return <Walkway3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'safety_line' && obs.vertices && obs.vertices.length >= 2) return <SafetyLine3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;
  if (obs.type === 'property_line' && obs.vertices && obs.vertices.length >= 2) return <PropertyLine3D obs={obs} roofHeight={roofHeight} pxPerMeter={pxPerMeter} />;

  // Polygon/rectangle obstruction
  if (obs.vertices && obs.vertices.length >= 3) {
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
    <group position={[cx, roofHeight, cy]} rotation={[0, -(obs.azimuth || 0) * Math.PI / 180, 0]}>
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
  const yaw = obs.azimuth !== undefined ? -(obs.azimuth || 0) * Math.PI / 180 : Math.PI / 4; 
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
    <group position={[cx, roofHeight, cy]} rotation={[0, -(obs.azimuth || 0) * Math.PI / 180, 0]}>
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
        <meshStandardMaterial color="#404040" metalness={0.6} />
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
    <group position={[cx, roofHeight, cy]} rotation={[0, -(obs.azimuth || 0) * Math.PI / 180, 0]}>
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

function StreetLight3D({ obs, roofHeight, pxPerMeter, store }: { obs: any; roofHeight: number; pxPerMeter: number; store?: any }) {
  if (!obs.center) return null;
  const cx = obs.center.x / pxPerMeter;
  const cy = obs.center.y / pxPerMeter;
  const h = obs.height || 4.5;
  const rad = -(obs.azimuth || 0) * (Math.PI / 180);
  const type = obs.lightType || 'solar_led';

  // Determine if it should glow (Night simulation OR when sun sim is off)
  const sim = store?.sunSimulation;
  const sunElev = sim?.enabled ? (sim.sunElevation ?? 45) : 45;
  const isNight = sunElev < 15;
  const isGlowing = obs.lightOn !== false && (!sim?.enabled || isNight);

  // Curve for Modern Curved Arm street light gooseneck
  const curvedArm = useMemo(() => {
    return new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, h - 1.2, 0),
      new THREE.Vector3(0, h - 0.4, 0.2),
      new THREE.Vector3(0, h + 0.1, 0.6),
      new THREE.Vector3(0, h + 0.15, 1.1),
      new THREE.Vector3(0, h + 0.05, 1.5),
    ]);
  }, [h]);

  return (
    <group position={[cx, roofHeight, cy]} rotation={[0, rad, 0]}>
      {/* ─── Type 1: Classic Victorian Lamp Post ─── */}
      {type === 'classic' && (
        <group>
          {/* Ornate Stepped Pedestal Base */}
          <mesh position={[0, 0.2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.22, 0.26, 0.4, 16]} />
            <meshStandardMaterial color="#18181b" roughness={0.7} metalness={0.5} />
          </mesh>
          <mesh position={[0, 0.65, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.12, 0.20, 0.5, 16]} />
            <meshStandardMaterial color="#18181b" roughness={0.7} metalness={0.5} />
          </mesh>
          <mesh position={[0, 0.95, 0]} castShadow receiveShadow>
            <sphereGeometry args={[0.15, 16, 16]} />
            <meshStandardMaterial color="#18181b" roughness={0.7} metalness={0.5} />
          </mesh>

          {/* Fluted Cast Iron Pole Shaft */}
          <mesh position={[0, 1.0 + (h - 1.8) / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.05, 0.08, h - 1.8, 16]} />
            <meshStandardMaterial color="#18181b" roughness={0.7} metalness={0.5} />
          </mesh>

          {/* Collar & Lantern Support Brackets */}
          <mesh position={[0, h - 0.8, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.12, 0.08, 0.15, 16]} />
            <meshStandardMaterial color="#18181b" roughness={0.7} metalness={0.5} />
          </mesh>
          {[0, 1, 2, 3].map(i => (
            <mesh key={i} position={[Math.cos(i * Math.PI / 2) * 0.08, h - 0.65, Math.sin(i * Math.PI / 2) * 0.08]} rotation={[0, -i * Math.PI / 2, Math.PI / 8]} castShadow>
              <cylinderGeometry args={[0.015, 0.015, 0.3, 8]} />
              <meshStandardMaterial color="#18181b" metalness={0.5} />
            </mesh>
          ))}

          {/* 4-Sided Lantern Cage */}
          <mesh position={[0, h - 0.45, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.26, 0.14, 0.6, 4]} />
            <meshStandardMaterial color="#18181b" wireframe wireframeLinewidth={3} roughness={0.7} metalness={0.5} />
          </mesh>
          {/* Inner Glowing Glass Panels */}
          <mesh position={[0, h - 0.45, 0]}>
            <cylinderGeometry args={[0.24, 0.13, 0.56, 4]} />
            <meshStandardMaterial 
              color={isGlowing ? "#fef08a" : "#fef9c3"} 
              emissive={isGlowing ? "#facc15" : "#000000"} 
              emissiveIntensity={isGlowing ? 3.5 : 0.2} 
              transparent opacity={0.85} roughness={0.2} 
            />
          </mesh>

          {/* Real Light Source at Night (No fake geometric cones!) */}
          {isGlowing && (
            <pointLight position={[0, h - 0.45, 0]} color="#fde047" intensity={8} distance={20} decay={2} castShadow />
          )}

          {/* Victorian Lantern Roof & Finial Spike */}
          <mesh position={[0, h - 0.08, 0]} rotation={[0, Math.PI / 4, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.06, 0.30, 0.22, 4]} />
            <meshStandardMaterial color="#18181b" roughness={0.7} metalness={0.5} />
          </mesh>
          <mesh position={[0, h + 0.08, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.02, 0.06, 0.12, 8]} />
            <meshStandardMaterial color="#18181b" roughness={0.7} metalness={0.5} />
          </mesh>
          <mesh position={[0, h + 0.16, 0]} castShadow receiveShadow>
            <sphereGeometry args={[0.04, 12, 12]} />
            <meshStandardMaterial color="#18181b" roughness={0.7} metalness={0.5} />
          </mesh>
        </group>
      )}

      {/* ─── Type 2: LED Solar Street Light (Matching Reference Image Exact Geometry & Dark Finish) ─── */}
      {type === 'solar_led' && (
        <group>
          {/* Thicker Base Sleeve Cover - Dark Charcoal */}
          <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.11, 0.12, 0.9, 16]} />
            <meshStandardMaterial color="#18181b" roughness={0.6} metalness={0.4} />
          </mesh>
          <mesh position={[0, 0.92, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.065, 0.11, 0.06, 16]} />
            <meshStandardMaterial color="#18181b" roughness={0.6} metalness={0.4} />
          </mesh>

          {/* Main Tall Pole Shaft - Dark Slate / Charcoal */}
          <mesh position={[0, 0.95 + (h - 1.2) / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.065, 0.065, h - 1.2, 16]} />
            <meshStandardMaterial color="#1e293b" roughness={0.5} metalness={0.4} />
          </mesh>

          {/* Top Mounting Collar / Neck - Dark Metal */}
          <mesh position={[0, h - 0.18, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.075, 0.07, 0.14, 16]} />
            <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.5} />
          </mesh>

          {/* Sculptural Aerodynamic LED Housing Head - Matte Dark Grey/Black */}
          <group position={[0, h - 0.06, 0]}>
            {/* Bulbous Rear Body (above pole) */}
            <mesh position={[0, 0, -0.05]} scale={[1, 0.7, 1.3]} castShadow receiveShadow>
              <sphereGeometry args={[0.18, 24, 24]} />
              <meshStandardMaterial color="#1f2937" roughness={0.3} metalness={0.4} />
            </mesh>
            {/* Side Ventilation Slits / Gills */}
            <mesh position={[0.17, 0.02, -0.05]}>
              <boxGeometry args={[0.02, 0.015, 0.12]} />
              <meshStandardMaterial color="#0f172a" roughness={0.5} />
            </mesh>
            <mesh position={[-0.17, 0.02, -0.05]}>
              <boxGeometry args={[0.02, 0.015, 0.12]} />
              <meshStandardMaterial color="#0f172a" roughness={0.5} />
            </mesh>
            <mesh position={[0.17, -0.02, -0.05]}>
              <boxGeometry args={[0.02, 0.015, 0.12]} />
              <meshStandardMaterial color="#0f172a" roughness={0.5} />
            </mesh>
            <mesh position={[-0.17, -0.02, -0.05]}>
              <boxGeometry args={[0.02, 0.015, 0.12]} />
              <meshStandardMaterial color="#0f172a" roughness={0.5} />
            </mesh>

            {/* Forward Tapering Beak / Arm */}
            <mesh position={[0, 0.01, 0.32]} rotation={[Math.PI / 24, 0, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.26, 0.09, 0.48]} />
              <meshStandardMaterial color="#1f2937" roughness={0.3} metalness={0.4} />
            </mesh>
            {/* Sleek Rounded Front Tip */}
            <mesh position={[0, 0.02, 0.56]} scale={[1, 0.5, 1]} castShadow receiveShadow>
              <cylinderGeometry args={[0.13, 0.13, 0.08, 16]} />
              <meshStandardMaterial color="#1f2937" roughness={0.3} metalness={0.4} />
            </mesh>

            {/* Underside High-Power LED Matrix Luminaire Panel */}
            <mesh position={[0, -0.038, 0.34]} rotation={[Math.PI / 24, 0, 0]}>
              <boxGeometry args={[0.20, 0.015, 0.38]} />
              <meshStandardMaterial 
                color={isGlowing ? "#fef08a" : "#334155"} 
                emissive={isGlowing ? "#ffffff" : "#000000"} 
                emissiveIntensity={isGlowing ? 2.5 : 0} 
                roughness={0.1} 
              />
            </mesh>
            {/* LED Matrix Grid Cells */}
            {[-0.05, 0.05].map((dx, idx) => (
              [-0.1, 0, 0.1].map((dz, jdx) => (
                <mesh key={`${idx}-${jdx}`} position={[dx, -0.045, 0.34 + dz]} rotation={[Math.PI / 24, 0, 0]}>
                  <boxGeometry args={[0.07, 0.008, 0.09]} />
                  <meshStandardMaterial 
                    color={isGlowing ? "#fef08a" : "#475569"} 
                    emissive={isGlowing ? "#facc15" : "#000000"} 
                    emissiveIntensity={isGlowing ? 4.0 : 0} 
                  />
                </mesh>
              ))
            ))}
          </group>

          {/* Real Light Source at Night (No fake geometric cones!) */}
          {isGlowing && (
            <pointLight position={[0, h - 0.1, 0.35]} color="#fef08a" intensity={10} distance={22} decay={2} castShadow />
          )}

          {/* Upward-Tilted Photovoltaic Solar Panel Array */}
          <group position={[0, h + 0.22, 0.1]} rotation={[-Math.PI / 7, 0, 0]}>
            {/* Panel Frame - Dark Anodized Aluminum */}
            <mesh castShadow receiveShadow>
              <boxGeometry args={[0.70, 0.025, 0.95]} />
              <meshStandardMaterial color="#334155" metalness={0.6} roughness={0.3} />
            </mesh>
            {/* Dark Slate / Navy Crystalline Solar Cells Surface */}
            <mesh position={[0, 0.014, 0]}>
              <boxGeometry args={[0.66, 0.005, 0.91]} />
              <meshStandardMaterial color="#0f172a" roughness={0.2} metalness={0.4} />
            </mesh>
            {/* Subtle Dark Grid Lines on PV Panel */}
            <mesh position={[0, 0.017, 0]}>
              <boxGeometry args={[0.008, 0.002, 0.91]} />
              <meshStandardMaterial color="#475569" metalness={0.8} />
            </mesh>
            <mesh position={[0, 0.017, 0]}>
              <boxGeometry args={[0.66, 0.002, 0.008]} />
              <meshStandardMaterial color="#475569" metalness={0.8} />
            </mesh>
          </group>
          {/* Sturdy Aluminum Mounting Bracket under Solar Panel (Shortened and lowered to NEVER poke through PV panel!) */}
          <mesh position={[0, h + 0.09, 0.04]} rotation={[-Math.PI / 14, 0, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.035, 0.05, 0.10, 16]} />
            <meshStandardMaterial color="#334155" metalness={0.6} roughness={0.4} />
          </mesh>
        </group>
      )}

      {/* ─── Type 3: Modern Curved Arm Street Light (Dark Gunmetal Finish) ─── */}
      {type === 'modern_curved' && (
        <group>
          {/* Stepped Gunmetal Base Shaft */}
          <mesh position={[0, 1.0, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.11, 0.13, 2.0, 16]} />
            <meshStandardMaterial color="#1e293b" roughness={0.4} metalness={0.6} />
          </mesh>
          <mesh position={[0, 2.05, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.07, 0.11, 0.1, 16]} />
            <meshStandardMaterial color="#1e293b" roughness={0.4} metalness={0.6} />
          </mesh>

          {/* Upper Metallic Pole Shaft */}
          <mesh position={[0, 2.1 + (h - 3.3) / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.06, 0.07, h - 3.3, 16]} />
            <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.6} />
          </mesh>

          {/* Sweeping Gooseneck Curved Arm */}
          <mesh castShadow receiveShadow>
            <tubeGeometry args={[curvedArm, 24, 0.045, 12, false]} />
            <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.6} />
          </mesh>

          {/* Circular Downward LED Luminaire Head */}
          <group position={[0, h + 0.05, 1.5]}>
            {/* Outer Circular Disk Casing - Dark Charcoal */}
            <mesh castShadow receiveShadow>
              <cylinderGeometry args={[0.22, 0.22, 0.06, 24]} />
              <meshStandardMaterial color="#1f2937" roughness={0.3} metalness={0.6} />
            </mesh>
            {/* Underside Glowing Circular Lens */}
            <mesh position={[0, -0.031, 0]}>
              <cylinderGeometry args={[0.18, 0.18, 0.01, 24]} />
              <meshStandardMaterial 
                color={isGlowing ? "#fef08a" : "#334155"} 
                emissive={isGlowing ? "#ffffff" : "#000000"} 
                emissiveIntensity={isGlowing ? 3.5 : 0} 
                roughness={0.1} 
              />
            </mesh>
          </group>

          {/* Real Light Source at Night (No fake geometric cones!) */}
          {isGlowing && (
            <pointLight position={[0, h + 0.01, 1.5]} color="#fef08a" intensity={10} distance={22} decay={2} castShadow />
          )}
        </group>
      )}
    </group>
  );
}

function GenericExtrusion3D({ obs, roofHeight, pxPerMeter, color, metalness = 0, roughness = 0.8 }: { obs: any; roofHeight: number; pxPerMeter: number, color: string, metalness?: number, roughness?: number }) {
  if (!obs.vertices) return null;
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

function Window3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  if (!obs.vertices || obs.vertices.length < 3) return null;
  
  const pts = obs.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
  const centerX = pts.reduce((sum: number, p: any) => sum + p.x, 0) / pts.length;
  const centerY = pts.reduce((sum: number, p: any) => sum + p.y, 0) / pts.length;
  
  let w = obs.width;
  let l = obs.length;
  if (!w || !l) {
    const minX = Math.min(...pts.map((p: any) => p.x));
    const maxX = Math.max(...pts.map((p: any) => p.x));
    const minY = Math.min(...pts.map((p: any) => p.y));
    const maxY = Math.max(...pts.map((p: any) => p.y));
    w = maxX - minX;
    l = maxY - minY;
  }
  
  let winW = w;
  let winT = l;
  let extraRot = 0;
  if (winT > winW) {
    const temp = winW;
    winW = winT;
    winT = temp;
    extraRot = Math.PI / 2;
  }
  winT = Math.min(winT, 0.15);
  
  const h = obs.height || 1.2;
  const elev = obs.elevation !== undefined ? obs.elevation : 1.0;
  const rad = -(obs.azimuth || 0) * Math.PI / 180 + extraRot;
  
  const frameW = Math.min(0.06, winW * 0.08);
  const frameD = winT + 0.02;
  const sillH = 0.04;
  
  // Dynamically scale mullions and sashes based on width (approx 0.7m per sash)
  const mullionW = 0.04;
  const sashCount = Math.max(1, Math.round(winW / 0.7));
  const totalClearW = winW - frameW * 2;
  const totalMullionsW = (sashCount - 1) * mullionW;
  const sashW = (totalClearW - totalMullionsW) / sashCount;
  const sashH = h - frameW * 2;
  const innerW = Math.min(0.04, sashW * 0.15);
  const leftEdge = -winW / 2 + frameW;

  return (
    <group position={[centerX, roofHeight + elev, centerY]} rotation={[0, rad, 0]}>
      {/* Outer Window Frame - Left */}
      <mesh position={[-winW / 2 + frameW / 2, h / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[frameW, h, frameD]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.3} />
      </mesh>
      {/* Outer Window Frame - Right */}
      <mesh position={[winW / 2 - frameW / 2, h / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[frameW, h, frameD]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.3} />
      </mesh>
      {/* Outer Window Frame - Top */}
      <mesh position={[0, h - frameW / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[winW, frameW, frameD]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.3} />
      </mesh>
      {/* Outer Window Frame - Bottom */}
      <mesh position={[0, frameW / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[winW, frameW, frameD]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.3} />
      </mesh>

      {/* Protruding Bottom Sill Ledge */}
      <mesh position={[0, -sillH / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[winW + 0.1, sillH, frameD + 0.06]} />
        <meshStandardMaterial color="#f1f5f9" roughness={0.4} />
      </mesh>

      {/* Dynamic Center Vertical Mullions */}
      {Array.from({ length: sashCount - 1 }).map((_, idx) => {
        const mullionX = leftEdge + (idx + 1) * sashW + idx * mullionW + mullionW / 2;
        return (
          <mesh key={`mullion-${idx}`} position={[mullionX, h / 2, 0]} receiveShadow castShadow>
            <boxGeometry args={[mullionW, sashH, winT]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.3} />
          </mesh>
        );
      })}

      {/* Dynamic Casement Sashes & Lil Blue Glassy Glass */}
      {Array.from({ length: sashCount }).map((_, idx) => {
        const sashX = leftEdge + idx * (sashW + mullionW) + sashW / 2;
        const hasHandle = sashCount > 1 && idx % 2 === 1;
        return (
          <group key={`sash-${idx}`} position={[sashX, h / 2, 0]}>
            {/* Inner sash frame border */}
            <mesh position={[-sashW / 2 + innerW / 2, 0, 0]}>
              <boxGeometry args={[innerW, sashH, winT * 0.8]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.3} />
            </mesh>
            <mesh position={[sashW / 2 - innerW / 2, 0, 0]}>
              <boxGeometry args={[innerW, sashH, winT * 0.8]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.3} />
            </mesh>
            <mesh position={[0, sashH / 2 - innerW / 2, 0]}>
              <boxGeometry args={[sashW - innerW * 2, innerW, winT * 0.8]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.3} />
            </mesh>
            <mesh position={[0, -sashH / 2 + innerW / 2, 0]}>
              <boxGeometry args={[sashW - innerW * 2, innerW, winT * 0.8]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.3} />
            </mesh>
            {/* Lil blue glassy glass pane */}
            <mesh position={[0, 0, 0]}>
              <boxGeometry args={[Math.max(0.01, sashW - innerW * 2), Math.max(0.01, sashH - innerW * 2), 0.012]} />
              <meshPhysicalMaterial color="#38bdf8" transparent={true} opacity={0.5} roughness={0.05} metalness={0.1} transmission={0.6} ior={1.5} />
            </mesh>
            {/* White/Silver Handle on right sash inner edge */}
            {hasHandle && (
              <mesh position={[-sashW / 2 + innerW + 0.01, -0.05, winT / 2 + 0.015]} receiveShadow>
                <boxGeometry args={[0.018, Math.min(0.12, sashH * 0.2), 0.03]} />
                <meshStandardMaterial color="#e2e8f0" metalness={0.3} roughness={0.2} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}

function Door3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  if (!obs.vertices || obs.vertices.length < 3) return null;
  
  const pts = obs.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
  const centerX = pts.reduce((sum: number, p: any) => sum + p.x, 0) / pts.length;
  const centerY = pts.reduce((sum: number, p: any) => sum + p.y, 0) / pts.length;
  
  let w = obs.width;
  let l = obs.length;
  if (!w || !l) {
    const minX = Math.min(...pts.map((p: any) => p.x));
    const maxX = Math.max(...pts.map((p: any) => p.x));
    const minY = Math.min(...pts.map((p: any) => p.y));
    const maxY = Math.max(...pts.map((p: any) => p.y));
    w = maxX - minX;
    l = maxY - minY;
  }
  
  let doorW = w;
  let doorT = l;
  let extraRot = 0;
  if (doorT > doorW) {
    const temp = doorW;
    doorW = doorT;
    doorT = temp;
    extraRot = Math.PI / 2;
  }
  doorT = Math.min(doorT, 0.15);
  
  const h = obs.height || 2.1;
  const rad = -(obs.azimuth || 0) * Math.PI / 180 + extraRot;
  const elev = obs.elevation || 0;
  
  const frameW = Math.min(0.07, doorW * 0.08);
  const frameD = doorT + 0.03;
  const panelW = doorW - frameW * 2;
  
  const upPanelH = h * 0.46;
  const upPanelY = h * 0.68;
  const lowPanelH = h * 0.28;
  const lowPanelY = h * 0.22;
  const moldW = panelW * 0.68;
  const moldT = doorT + 0.015;
  
  const handleX = -panelW / 2 + 0.12;
  const handleY = h * 0.48;

  return (
    <group position={[centerX, roofHeight + elev, centerY]} rotation={[0, rad, 0]}>
      {/* Outer Frame - Left Casing */}
      <mesh position={[-doorW / 2 + frameW / 2, h / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[frameW, h, frameD]} />
        <meshStandardMaterial color="#374151" roughness={0.7} />
      </mesh>
      {/* Outer Frame - Right Casing */}
      <mesh position={[doorW / 2 - frameW / 2, h / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[frameW, h, frameD]} />
        <meshStandardMaterial color="#374151" roughness={0.7} />
      </mesh>
      {/* Outer Frame - Top Header Casing */}
      <mesh position={[0, h - frameW / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[doorW, frameW, frameD]} />
        <meshStandardMaterial color="#374151" roughness={0.7} />
      </mesh>

      {/* Main Door Slab */}
      <mesh position={[0, (h - frameW) / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[panelW, h - frameW, doorT]} />
        <meshStandardMaterial color="#4b5563" roughness={0.6} />
      </mesh>

      {/* Upper Molded Relief Panel */}
      <mesh position={[0, upPanelY, 0]} receiveShadow castShadow>
        <boxGeometry args={[moldW, upPanelH, moldT]} />
        <meshStandardMaterial color="#3f434d" roughness={0.5} />
      </mesh>
      <mesh position={[0, upPanelY, 0]} receiveShadow castShadow>
        <boxGeometry args={[moldW * 0.85, upPanelH * 0.88, moldT + 0.008]} />
        <meshStandardMaterial color="#4b5563" roughness={0.5} />
      </mesh>

      {/* Lower Molded Relief Panel */}
      <mesh position={[0, lowPanelY, 0]} receiveShadow castShadow>
        <boxGeometry args={[moldW, lowPanelH, moldT]} />
        <meshStandardMaterial color="#3f434d" roughness={0.5} />
      </mesh>
      <mesh position={[0, lowPanelY, 0]} receiveShadow castShadow>
        <boxGeometry args={[moldW * 0.85, lowPanelH * 0.82, moldT + 0.008]} />
        <meshStandardMaterial color="#4b5563" roughness={0.5} />
      </mesh>

      {/* Metallic Chrome Handle & Rosette (Front Face) */}
      <group position={[handleX, handleY, doorT / 2 + 0.01]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[0.028, 0.028, 0.01, 16]} />
          <meshStandardMaterial color="#e5e7eb" metalness={0.9} roughness={0.1} />
        </mesh>
        <mesh position={[0.05, 0, 0.018]} receiveShadow castShadow>
          <boxGeometry args={[0.11, 0.016, 0.022]} />
          <meshStandardMaterial color="#f3f4f6" metalness={0.95} roughness={0.05} />
        </mesh>
        <mesh position={[0, -0.06, 0]} rotation={[Math.PI / 2, 0, 0]} receiveShadow>
          <cylinderGeometry args={[0.018, 0.018, 0.008, 16]} />
          <meshStandardMaterial color="#d1d5db" metalness={0.8} roughness={0.2} />
        </mesh>
      </group>

      {/* Metallic Chrome Handle (Back Face) */}
      <group position={[handleX, handleY, -doorT / 2 - 0.01]} rotation={[0, Math.PI, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[0.028, 0.028, 0.01, 16]} />
          <meshStandardMaterial color="#e5e7eb" metalness={0.9} roughness={0.1} />
        </mesh>
        <mesh position={[0.05, 0, 0.018]} receiveShadow castShadow>
          <boxGeometry args={[0.11, 0.016, 0.022]} />
          <meshStandardMaterial color="#f3f4f6" metalness={0.95} roughness={0.05} />
        </mesh>
      </group>

      {/* Silver Hinges */}
      <mesh position={[panelW / 2 - 0.01, h * 0.85, doorT / 2 + 0.002]}>
        <boxGeometry args={[0.02, 0.08, 0.004]} />
        <meshStandardMaterial color="#d1d5db" metalness={0.8} roughness={0.3} />
      </mesh>
      <mesh position={[panelW / 2 - 0.01, h * 0.15, doorT / 2 + 0.002]}>
        <boxGeometry args={[0.02, 0.08, 0.004]} />
        <meshStandardMaterial color="#d1d5db" metalness={0.8} roughness={0.3} />
      </mesh>
    </group>
  );
}

function Gate3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  if (!obs.vertices || obs.vertices.length < 3) return null;
  
  const pts = obs.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
  const centerX = pts.reduce((sum: number, p: any) => sum + p.x, 0) / pts.length;
  const centerY = pts.reduce((sum: number, p: any) => sum + p.y, 0) / pts.length;
  
  let w = obs.width;
  let l = obs.length;
  if (!w || !l) {
    const minX = Math.min(...pts.map((p: any) => p.x));
    const maxX = Math.max(...pts.map((p: any) => p.x));
    const minY = Math.min(...pts.map((p: any) => p.y));
    const maxY = Math.max(...pts.map((p: any) => p.y));
    w = maxX - minX;
    l = maxY - minY;
  }
  
  let gateW = w;
  let gateT = l;
  let extraRot = 0;
  if (gateT > gateW) {
    const temp = gateW;
    gateW = gateT;
    gateT = temp;
    extraRot = Math.PI / 2;
  }
  gateT = Math.min(gateT, 0.2);
  
  const h = obs.height || 2.5;
  const rad = -(obs.azimuth || 0) * Math.PI / 180 + extraRot;
  const elev = obs.elevation || 0;
  
  const pillarW = 0.25;
  const pillarH = h + 0.2;
  const clearW = gateW - pillarW * 2;
  const barCount = Math.max(3, Math.floor(clearW / 0.18));
  
  return (
    <group position={[centerX, roofHeight + elev, centerY]} rotation={[0, rad, 0]}>
      {/* Left Pillar */}
      <mesh position={[-gateW / 2 + pillarW / 2, pillarH / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[pillarW, pillarH, gateT * 1.5]} />
        <meshStandardMaterial color="#475569" roughness={0.8} />
      </mesh>
      {/* Right Pillar */}
      <mesh position={[gateW / 2 - pillarW / 2, pillarH / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[pillarW, pillarH, gateT * 1.5]} />
        <meshStandardMaterial color="#475569" roughness={0.8} />
      </mesh>
      {/* Top Gate Frame Bar */}
      <mesh position={[0, h - 0.05, 0]} receiveShadow castShadow>
        <boxGeometry args={[clearW, 0.1, gateT * 0.8]} />
        <meshStandardMaterial color="#f59e0b" metalness={0.7} roughness={0.3} />
      </mesh>
      {/* Bottom Gate Frame Bar */}
      <mesh position={[0, 0.15, 0]} receiveShadow castShadow>
        <boxGeometry args={[clearW, 0.1, gateT * 0.8]} />
        <meshStandardMaterial color="#f59e0b" metalness={0.7} roughness={0.3} />
      </mesh>
      {/* Middle Gate Horizontal Bar */}
      <mesh position={[0, h / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[clearW, 0.08, gateT * 0.6]} />
        <meshStandardMaterial color="#f59e0b" metalness={0.7} roughness={0.3} />
      </mesh>
      {/* Vertical Pickets */}
      {Array.from({ length: barCount }).map((_, idx) => {
        const xPos = -clearW / 2 + ((idx + 0.5) / barCount) * clearW;
        return (
          <mesh key={`picket-${idx}`} position={[xPos, h / 2, 0]} receiveShadow castShadow>
            <boxGeometry args={[0.04, h - 0.1, gateT * 0.5]} />
            <meshStandardMaterial color="#1e293b" metalness={0.8} roughness={0.2} />
          </mesh>
        );
      })}
    </group>
  );
}

function Road3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  if (!obs.vertices || obs.vertices.length < 3) return null;
  
  const pts = obs.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
  const centerX = pts.reduce((sum: number, p: any) => sum + p.x, 0) / pts.length;
  const centerY = pts.reduce((sum: number, p: any) => sum + p.y, 0) / pts.length;
  
  // Determine dimensions
  let w = obs.width;
  let l = obs.length;
  if (!w || !l) {
    const minX = Math.min(...pts.map((p: any) => p.x));
    const maxX = Math.max(...pts.map((p: any) => p.x));
    const minY = Math.min(...pts.map((p: any) => p.y));
    const maxY = Math.max(...pts.map((p: any) => p.y));
    w = maxX - minX;
    l = maxY - minY;
  }
  
  let roadWidth = w;
  let roadLength = l;
  let extraRot = 0;
  if (roadWidth > roadLength) {
    const temp = roadWidth;
    roadWidth = roadLength;
    roadLength = temp;
    extraRot = Math.PI / 2;
  }

  const h = obs.height || 0.05; // Base asphalt height
  const rad = -(obs.azimuth || 0) * Math.PI / 180 + extraRot;
  
  const halfW = roadWidth / 2;
  const halfL = roadLength / 2;
  
  // Curbs / Shoulders on outer edges
  const curbW = Math.min(0.4, roadWidth * 0.08);
  const curbH = h + 0.05; // Raised grey curb
  
  // Double yellow lines inside curbs
  const yellowW = Math.min(0.08, roadWidth * 0.015);
  const yellowGap = yellowW * 0.8;
  const yellowY = h + 0.005; // Slightly above asphalt
  
  const leftY1 = -halfW + curbW + yellowW / 2 + 0.05;
  const leftY2 = leftY1 + yellowW + yellowGap;
  const rightY1 = halfW - curbW - yellowW / 2 - 0.05;
  const rightY2 = rightY1 - yellowW - yellowGap;
  
  // Centerline dashes
  const lanes = obs.roadLanes || 2;
  const dashL = Math.min(2.5, Math.max(1.0, roadLength * 0.1));
  const dashGap = dashL * 0.6;
  const dashW = Math.min(0.12, roadWidth * 0.025);
  
  const dashes: number[] = [];
  let currZ = -halfL + dashL / 2 + 0.5;
  while (currZ <= halfL - dashL / 2 - 0.5) {
    dashes.push(currZ);
    currZ += dashL + dashGap;
  }

  return (
    <group position={[centerX, roofHeight, centerY]} rotation={[0, rad, 0]}>
      {/* Dark Asphalt Surface */}
      <mesh position={[0, h / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[roadWidth, h, roadLength]} />
        <meshStandardMaterial color="#262626" roughness={0.95} metalness={0.1} />
      </mesh>
      
      {/* Left & Right Grey Curbs */}
      <mesh position={[-halfW + curbW / 2, curbH / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[curbW, curbH, roadLength]} />
        <meshStandardMaterial color="#6b7280" roughness={0.8} />
      </mesh>
      <mesh position={[halfW - curbW / 2, curbH / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[curbW, curbH, roadLength]} />
        <meshStandardMaterial color="#6b7280" roughness={0.8} />
      </mesh>

      {/* Double Yellow Line - Left Edge */}
      <mesh position={[leftY1, yellowY / 2, 0]} receiveShadow>
        <boxGeometry args={[yellowW, yellowY, roadLength]} />
        <meshStandardMaterial color="#facc15" roughness={0.5} />
      </mesh>
      <mesh position={[leftY2, yellowY / 2, 0]} receiveShadow>
        <boxGeometry args={[yellowW, yellowY, roadLength]} />
        <meshStandardMaterial color="#facc15" roughness={0.5} />
      </mesh>

      {/* Double Yellow Line - Right Edge */}
      <mesh position={[rightY1, yellowY / 2, 0]} receiveShadow>
        <boxGeometry args={[yellowW, yellowY, roadLength]} />
        <meshStandardMaterial color="#facc15" roughness={0.5} />
      </mesh>
      <mesh position={[rightY2, yellowY / 2, 0]} receiveShadow>
        <boxGeometry args={[yellowW, yellowY, roadLength]} />
        <meshStandardMaterial color="#facc15" roughness={0.5} />
      </mesh>

      {/* Centerline styling based on lanes */}
      {lanes === 2 && dashes.map((zPos, idx) => (
        <mesh key={`dash-${idx}`} position={[0, (h + 0.006) / 2, zPos]} receiveShadow>
          <boxGeometry args={[dashW, h + 0.006, dashL]} />
          <meshStandardMaterial color="#ffffff" roughness={0.4} />
        </mesh>
      ))}

      {lanes === 4 && (
        <>
          {/* Double yellow center divider */}
          <mesh position={[-yellowW - 0.03, yellowY / 2, 0]} receiveShadow>
            <boxGeometry args={[yellowW, yellowY, roadLength]} />
            <meshStandardMaterial color="#facc15" roughness={0.5} />
          </mesh>
          <mesh position={[yellowW + 0.03, yellowY / 2, 0]} receiveShadow>
            <boxGeometry args={[yellowW, yellowY, roadLength]} />
            <meshStandardMaterial color="#facc15" roughness={0.5} />
          </mesh>
          {/* White dashed lane dividers for lanes 1|2 and 3|4 */}
          {dashes.map((zPos, idx) => (
            <group key={`dash4-${idx}`}>
              <mesh position={[-roadWidth / 4, (h + 0.006) / 2, zPos]} receiveShadow>
                <boxGeometry args={[dashW, h + 0.006, dashL]} />
                <meshStandardMaterial color="#ffffff" roughness={0.4} />
              </mesh>
              <mesh position={[roadWidth / 4, (h + 0.006) / 2, zPos]} receiveShadow>
                <boxGeometry args={[dashW, h + 0.006, dashL]} />
                <meshStandardMaterial color="#ffffff" roughness={0.4} />
              </mesh>
            </group>
          ))}
        </>
      )}
    </group>
  );
}

function SolarWH3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  if (!obs.vertices) return null;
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
  const tubeColor = "#000000"; // dark blue/black tubes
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
  if (!obs.vertices) return null;
  const pts = obs.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
  if (pts.length < 2) return null;
  const p1 = pts[0];
  const p2 = pts[1];
  
  const x1 = p1.x;
  const z1 = p1.y;
  const x2 = p2.x;
  const z2 = p2.y;

  const y1 = obs.roofId ? roofHeight : 0;
  const y2 = obs.roofId ? roofHeight + (obs.height || 3) : (obs.height || 3);

  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  
  const length3D = Math.sqrt(dx*dx + dy*dy + dz*dz) || 0.1;
  
  const cx = x1 + dx / 2;
  const cy = y1 + dy / 2;
  const cz = z1 + dz / 2;

  const quaternion = useMemo(() => {
    const q = new THREE.Quaternion();
    const vec = new THREE.Vector3(dx, dy, dz);
    if (vec.length() > 0) {
      vec.normalize();
      const up = new THREE.Vector3(0, 1, 0);
      if (Math.abs(vec.x) < 0.0001 && Math.abs(vec.z) < 0.0001) {
          // Perfectly vertical ladder
          q.setFromUnitVectors(up, vec);
      } else {
          const xAxis = new THREE.Vector3().crossVectors(up, vec).normalize();
          const zAxis = new THREE.Vector3().crossVectors(xAxis, vec).normalize();
          const m = new THREE.Matrix4();
          m.makeBasis(xAxis, vec, zAxis);
          q.setFromRotationMatrix(m);
      }
      if (obs.azimuth) {
          // Apply yaw around World Y axis to rotate the entire ladder around its center!
          const yaw = new THREE.Quaternion().setFromAxisAngle(up, -obs.azimuth * Math.PI / 180);
          q.premultiply(yaw);
      }
    }
    return q;
  }, [dx, dy, dz, obs.azimuth]);

  return (
    <group position={[cx, cy, cz]} quaternion={quaternion}>
      {/* Left Rail */}
      <mesh position={[-0.25, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.05, length3D, 0.1]} />
        <meshStandardMaterial color="#9ca3af" metalness={0.8} />
      </mesh>
      {/* Right Rail */}
      <mesh position={[0.25, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.05, length3D, 0.1]} />
        <meshStandardMaterial color="#9ca3af" metalness={0.8} />
      </mesh>
      {/* Rungs */}
      {Array.from({ length: Math.floor(length3D / 0.3) }).map((_, i) => {
        const rungY = -length3D / 2 + i * 0.3 + 0.15;
        return (
          <mesh key={i} position={[0, rungY, 0]} rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
            <cylinderGeometry args={[0.015, 0.015, 0.5, 8]} />
            <meshStandardMaterial color="#9ca3af" metalness={0.8} />
          </mesh>
        );
      })}
    </group>
  );
}

function Walkway3D({ obs, roofHeight, pxPerMeter }: { obs: any; roofHeight: number; pxPerMeter: number }) {
  if (!obs.vertices || obs.vertices.length < 3) return null;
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
  if (!obs.vertices || obs.vertices.length < 2) return null;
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
    
    ctx.fillStyle = '#171717';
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
  if (!obs.vertices || obs.vertices.length < 2) return null;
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
                color="#404040"
                emissive="#171717"
                emissiveIntensity={0.5}
              />
            </mesh>
            <mesh position={[seg.start.x, wallHeight / 2, seg.start.z]}>
              <cylinderGeometry args={[0.04, 0.04, wallHeight, 8]} />
              <meshStandardMaterial color="#404040" emissive="#171717" emissiveIntensity={0.8} />
            </mesh>
            {i === segments.length - 1 && (
              <mesh position={[seg.end.x, wallHeight / 2, seg.end.z]}>
                <cylinderGeometry args={[0.04, 0.04, wallHeight, 8]} />
                <meshStandardMaterial color="#404040" emissive="#171717" emissiveIntensity={0.8} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}

function getClosestPointOnLineSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 {
  const ab = new THREE.Vector3().subVectors(b, a);
  const ap = new THREE.Vector3().subVectors(p, a);
  let t = ap.dot(ab) / ab.dot(ab);
  if (isNaN(t)) t = 0;
  t = Math.max(0, Math.min(1, t));
  return new THREE.Vector3().copy(a).add(ab.multiplyScalar(t));
}

// ─── Wall mounting geometry for inverters ────────────────────────────────────
// Physical dimensions of the inverter body (must stay in sync with Inverter3D).
const INVERTER_BODY_W = 0.6;
const INVERTER_BODY_H = 0.8;
const INVERTER_BODY_D = 0.25;

/**
 * Given a world-space point on a building's wall, work out how to mount the
 * inverter flat against the outer face of the nearest wall. Returns the snapped
 * position (in px), the elevation (absolute world Y), the outward-facing
 * rotation (degrees) and which wall edge it belongs to.
 *
 * If `forceWallIndex` is provided the result is constrained to that wall edge
 * (used while dragging so the inverter stays on the same wall).
 */
function computeWallMount(roof: any, world: THREE.Vector3, pxPerMeter: number, forceWallIndex?: number) {
  if (!roof?.vertices || roof.vertices.length < 2) return null;
  const verts: THREE.Vector2[] = roof.vertices.map(
    (v: any) => new THREE.Vector2(v.x / pxPerMeter, v.y / pxPerMeter)
  );
  const baseHeight = roof.baseHeight || 0;
  const buildingHeight = roof.height ?? 3;

  // Polygon centroid (to determine the outward direction of each wall).
  const cx = verts.reduce((s, p) => s + p.x, 0) / verts.length;
  const cy = verts.reduce((s, p) => s + p.y, 0) / verts.length;

  const pt = new THREE.Vector2(world.x, world.z);

  let best: { dist: number; i: number; a: THREE.Vector2; b: THREE.Vector2; dir: THREE.Vector2; len: number; t: number } | null = null;
  for (let i = 0; i < verts.length; i++) {
    if (forceWallIndex !== undefined && i !== forceWallIndex) continue;
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const ab = new THREE.Vector2().subVectors(b, a);
    const len = ab.length();
    if (len < 1e-6) continue;
    const dir = ab.clone().divideScalar(len);
    let t = new THREE.Vector2().subVectors(pt, a).dot(dir) / len;
    t = Math.max(0, Math.min(1, t));
    const proj = a.clone().add(dir.clone().multiplyScalar(t * len));
    const dist = proj.distanceTo(pt);
    if (!best || dist < best.dist) best = { dist, i, a, b, dir, len, t };
  }
  if (!best) return null;

  // Outward normal of the wall edge (points away from the polygon centroid).
  let n = new THREE.Vector2(best.dir.y, -best.dir.x);
  const mid = best.a.clone().add(best.b).multiplyScalar(0.5);
  const toCentroid = new THREE.Vector2(cx - mid.x, cy - mid.y);
  if (n.dot(toCentroid) > 0) n.negate();

  // Keep the whole body on the wall: clamp the along-wall position.
  const halfW = INVERTER_BODY_W / 2;
  const margin = Math.min(halfW + 0.05, best.len / 2);
  let along = best.t * best.len;
  along = Math.max(margin, Math.min(best.len - margin, along));

  const posOnEdge = best.a.clone().add(best.dir.clone().multiplyScalar(along));
  // Push the body out so it sits proud of the wall instead of inside it.
  const offset = INVERTER_BODY_D / 2 + 0.02;
  const finalPos = posOnEdge.clone().add(n.clone().multiplyScalar(offset));

  // Clamp elevation so the body stays within the wall height.
  const halfH = INVERTER_BODY_H / 2;
  const minEl = baseHeight + halfH + 0.05;
  const maxEl = baseHeight + buildingHeight - halfH - 0.05;
  let elevation = world.y;
  if (maxEl >= minEl) elevation = Math.max(minEl, Math.min(maxEl, elevation));
  else elevation = baseHeight + buildingHeight / 2;

  // Rotation so the inverter's front face (+Z local) points outward.
  const rotation = (Math.atan2(n.x, n.y) * 180) / Math.PI;

  return {
    x: finalPos.x * pxPerMeter,
    y: finalPos.y * pxPerMeter,
    elevation,
    rotation,
    wallIndex: best.i,
  };
}

/**
 * Reconstruct the geometry needed to draw the four wall-edge dimension lines
 * for an already placed wall-mounted inverter.
 */
function getWallDims(roof: any, inv: any, pxPerMeter: number) {
  if (!roof?.vertices || roof.vertices.length < 2) return null;
  const n = roof.vertices.length;
  const i = ((inv.wallIndex ?? 0) % n + n) % n;
  const av = roof.vertices[i];
  const bv = roof.vertices[(i + 1) % n];
  if (!av || !bv) return null;

  const a = new THREE.Vector2(av.x / pxPerMeter, av.y / pxPerMeter);
  const b = new THREE.Vector2(bv.x / pxPerMeter, bv.y / pxPerMeter);
  const ab = new THREE.Vector2().subVectors(b, a);
  const len = ab.length();
  if (len < 1e-6) return null;
  const dir = ab.clone().divideScalar(len);

  const invPos = new THREE.Vector2(inv.x / pxPerMeter, inv.y / pxPerMeter);
  let along = new THREE.Vector2().subVectors(invPos, a).dot(dir);
  along = Math.max(0, Math.min(len, along));
  const posOnEdge = a.clone().add(dir.clone().multiplyScalar(along));

  const baseHeight = roof.baseHeight || 0;
  const buildingHeight = roof.height ?? 3;
  const topY = baseHeight + buildingHeight;
  const elevation = inv.elevation ?? baseHeight + buildingHeight / 2;

  return { a, b, len, along, posOnEdge, baseHeight, topY, elevation, invPos };
}

/** Dimension lines from a wall-mounted inverter to all four wall edges. */
function WallDimensionLines3D({ roof, inv, pxPerMeter }: { roof: any; inv: any; pxPerMeter: number }) {
  const dims = getWallDims(roof, inv, pxPerMeter);
  if (!dims) return null;

  const { a, b, len, along, posOnEdge, baseHeight, topY, elevation, invPos } = dims;
  const origin = new THREE.Vector3(invPos.x, elevation, invPos.y);

  const targets = [
    { pt: new THREE.Vector3(a.x, elevation, a.y), dist: along },                 // left edge
    { pt: new THREE.Vector3(b.x, elevation, b.y), dist: len - along },           // right edge
    { pt: new THREE.Vector3(posOnEdge.x, baseHeight, posOnEdge.y), dist: elevation - baseHeight }, // bottom edge
    { pt: new THREE.Vector3(posOnEdge.x, topY, posOnEdge.y), dist: topY - elevation },             // top edge
  ];

  return (
    <group>
      {targets.map((t, idx) => (
        <group key={idx}>
          <DreiLine points={[origin, t.pt]} color="#eab308" dashed dashSize={0.4} gapSize={0.2} lineWidth={2} />
          <DreiText
            position={origin.clone().lerp(t.pt, 0.5).add(new THREE.Vector3(0, 0.15, 0))}
            color="#eab308"
            fontSize={0.35}
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.04}
            outlineColor="#000000"
          >
            {Math.max(0, t.dist).toFixed(2)}m
          </DreiText>
        </group>
      ))}
    </group>
  );
}

function DimensionLines3D({ pxPerMeter, dragPos, vertices, elevation }: { pxPerMeter: number; dragPos: THREE.Vector3; vertices: {x: number, y: number}[]; elevation: number }) {
  if (!dragPos || !vertices || vertices.length < 2) return null;
  
  const edges = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    
    const pA = new THREE.Vector3(a.x / pxPerMeter, elevation, a.y / pxPerMeter);
    const pB = new THREE.Vector3(b.x / pxPerMeter, elevation, b.y / pxPerMeter);
    const closest = getClosestPointOnLineSegment(dragPos, pA, pB);
    const dist = dragPos.distanceTo(closest);
    
    // Only show lines if they are somewhat close or meaningful
    edges.push({ closest, dist });
  }

  return (
    <group>
      {edges.map((edge, idx) => (
        <group key={idx}>
          <DreiLine points={[dragPos, edge.closest]} color="#eab308" dashed dashSize={0.5} gapSize={0.2} lineWidth={2} />
          <DreiText 
            position={dragPos.clone().lerp(edge.closest, 0.5).add(new THREE.Vector3(0, 0.2, 0))} 
            color="#eab308" 
            fontSize={0.4} 
            anchorX="center" 
            anchorY="middle"
            outlineWidth={0.05}
            outlineColor="#000000"
          >
            {edge.dist.toFixed(2)}m
          </DreiText>
        </group>
      ))}
    </group>
  );
}

function Inverter3DWrapper({ inv, store, controlsRef }: { inv: any; store: any; controlsRef: any }) {
  if (inv.mountType === 'wall') {
    return <InverterWallWrapper inv={inv} store={store} controlsRef={controlsRef} />;
  }
  return <InverterSurfaceWrapper inv={inv} store={store} controlsRef={controlsRef} />;
}

function InverterWallWrapper({ inv, store, controlsRef }: { inv: any; store: any; controlsRef: any }) {
  const isSelected = store.selectedIds.includes(inv.id);
  const pxPerMeter = store.pxPerMeter;
  const cx = inv.x / pxPerMeter;
  const cy = inv.y / pxPerMeter;

  const [isDragging, setIsDragging] = useState(false);
  const [dragInv, setDragInv] = useState<any | null>(null);
  const { camera, raycaster } = useThree();

  const roof = store.roofs.find((r: any) => r.id === inv.roofId);

  // Vertical plane through the wall edge, used to track the pointer while dragging.
  const plane = useMemo(() => {
    if (!roof) return new THREE.Plane(new THREE.Vector3(0, 0, 1), -cy);
    const n = roof.vertices.length;
    const i = ((inv.wallIndex ?? 0) % n + n) % n;
    const a = roof.vertices[i];
    const b = roof.vertices[(i + 1) % n];
    const ax = a.x / pxPerMeter, ay = a.y / pxPerMeter;
    const bx = b.x / pxPerMeter, by = b.y / pxPerMeter;
    const dir = new THREE.Vector2(bx - ax, by - ay).normalize();
    const normal = new THREE.Vector3(dir.y, 0, -dir.x).normalize();
    const point = new THREE.Vector3(ax, 0, ay);
    return new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point);
  }, [roof, inv.wallIndex, pxPerMeter, cx, cy]);

  const display = isDragging && dragInv ? dragInv : inv;

  return (
    <>
      <group
        onClick={(e) => {
          if (store.activeTool === 'select' && !isDragging) {
            e.stopPropagation();
            store.selectObjects([inv.id], 'inverter');
          }
        }}
        onPointerOver={(e) => {
          if (store.activeTool === 'select') {
            e.stopPropagation();
            document.body.style.cursor = 'grab';
          }
        }}
        onPointerOut={() => { document.body.style.cursor = 'default'; }}
        onPointerDown={(e) => {
          if (store.activeTool === 'select' && isSelected) {
            e.stopPropagation();
            (e.target as Element).setPointerCapture(e.pointerId);
            setIsDragging(true);
            setDragInv(inv);
            if (controlsRef.current) controlsRef.current.enabled = false;
            document.body.style.cursor = 'grabbing';
          }
        }}
        onPointerMove={(e) => {
          if (isDragging && roof) {
            e.stopPropagation();
            raycaster.setFromCamera(e.pointer, camera);
            const target = new THREE.Vector3();
            if (raycaster.ray.intersectPlane(plane, target)) {
              const mount = computeWallMount(roof, target, pxPerMeter, inv.wallIndex);
              if (mount) {
                setDragInv({ ...inv, x: mount.x, y: mount.y, elevation: mount.elevation, rotation: mount.rotation });
              }
            }
          }
        }}
        onPointerUp={(e) => {
          if (isDragging) {
            e.stopPropagation();
            (e.target as Element).releasePointerCapture(e.pointerId);
            setIsDragging(false);
            if (controlsRef.current) controlsRef.current.enabled = true;
            document.body.style.cursor = 'grab';
            if (dragInv) {
              store.updateInverter(inv.id, {
                x: dragInv.x,
                y: dragInv.y,
                elevation: dragInv.elevation,
                rotation: dragInv.rotation,
              });
              setDragInv(null);
            }
          }
        }}
      >
        <Inverter3D inv={display} store={store} />
      </group>

      {isDragging && roof && (
        <WallDimensionLines3D roof={roof} inv={display} pxPerMeter={pxPerMeter} />
      )}
    </>
  );
}

function InverterSurfaceWrapper({ inv, store, controlsRef }: { inv: any; store: any; controlsRef: any }) {
  const isSelected = store.selectedIds.includes(inv.id);
  const dragRef = useRef<THREE.Group>(null);
  const pxPerMeter = store.pxPerMeter;
  const cx = inv.x / pxPerMeter;
  const cy = inv.y / pxPerMeter;
  
  const [isDragging, setIsDragging] = useState(false);
  const [dragPos, setDragPos] = useState<THREE.Vector3 | null>(null);
  const { camera, raycaster } = useThree();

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
  
  const currentPt = dragPos ? {x: dragPos.x, y: dragPos.z} : {x: cx, y: cy};
  const activeRoof = store.roofs.find((r: any) => isPointInPolygon(currentPt, r.vertices));
  const surfaceHeight = activeRoof ? (activeRoof.baseHeight || 0) + (activeRoof.height ?? 3) + 0.2 : -0.1;
  const currentElevation = inv.elevation !== undefined ? inv.elevation : (surfaceHeight + 0.8 / 2);

  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -currentElevation), [currentElevation]);

  return (
    <>
      <group 
        ref={dragRef}
        position={dragPos || [cx, 0, cy]}
        onClick={(e) => {
          if (store.activeTool === 'select' && !isDragging) {
            e.stopPropagation();
            store.selectObjects([inv.id], 'inverter');
          }
        }}
        onPointerOver={(e) => {
          if (store.activeTool === 'select') {
            e.stopPropagation();
            document.body.style.cursor = 'grab';
          }
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'default';
        }}
        onPointerDown={(e) => {
           if (store.activeTool === 'select' && isSelected) {
              e.stopPropagation();
              (e.target as Element).setPointerCapture(e.pointerId);
              setIsDragging(true);
              setDragPos(new THREE.Vector3(cx, 0, cy));
              if (controlsRef.current) controlsRef.current.enabled = false;
              document.body.style.cursor = 'grabbing';
           }
        }}
        onPointerMove={(e) => {
           if (isDragging) {
              e.stopPropagation();
              raycaster.setFromCamera(e.pointer, camera);
              const target = new THREE.Vector3();
              raycaster.ray.intersectPlane(plane, target);
              // Maintain original Y elevation during drag visually? Yes, target.y is 0 because plane is at Y=0.
              setDragPos(target);
           }
        }}
        onPointerUp={(e) => {
           if (isDragging) {
              e.stopPropagation();
              (e.target as Element).releasePointerCapture(e.pointerId);
              setIsDragging(false);
              document.body.style.cursor = 'grab';
              if (controlsRef.current) controlsRef.current.enabled = true;
              
              if (dragPos) {
                 // Check if the drag ended near a wall — snap to it if so.
                 const world = new THREE.Vector3(dragPos.x, surfaceHeight, dragPos.z);
                 let bestWallMount: any = null;
                 let bestDist = Infinity;
                 for (const roof of store.roofs) {
                   if (!roof.vertices || roof.vertices.length < 2) continue;
                   const verts = roof.vertices.map((v: any) => ({
                     x: v.x / pxPerMeter, y: v.y / pxPerMeter
                   }));
                   const pt = { x: dragPos.x, y: dragPos.z };
                   for (let i = 0; i < verts.length; i++) {
                     const a = verts[i];
                     const b = verts[(i + 1) % verts.length];
                     const dx = b.x - a.x, dy = b.y - a.y;
                     const len = Math.sqrt(dx*dx + dy*dy);
                     if (len < 1e-6) continue;
                     const dirX = dx/len, dirY = dy/len;
                     let t = ((pt.x - a.x) * dirX + (pt.y - a.y) * dirY) / len;
                     t = Math.max(0, Math.min(1, t));
                     const projX = a.x + dirX * t * len;
                     const projY = a.y + dirY * t * len;
                     const dist = Math.sqrt((projX - pt.x)**2 + (projY - pt.y)**2);
                     if (dist < bestDist) {
                       bestDist = dist;
                       bestWallMount = { roof, dist };
                     }
                   }
                 }

                 if (bestWallMount && bestDist < 1.5) {
                   const mount = computeWallMount(bestWallMount.roof, world, pxPerMeter);
                   if (mount) {
                     store.updateInverter(inv.id, {
                       x: mount.x,
                       y: mount.y,
                       elevation: mount.elevation,
                       rotation: mount.rotation,
                       mountType: 'wall',
                       roofId: bestWallMount.roof.id,
                       wallIndex: mount.wallIndex,
                     });
                     setDragPos(null);
                     return;
                   }
                 }

                 // No wall nearby — place as surface and clear any stale wall state.
                 store.updateInverter(inv.id, {
                    x: dragPos.x * pxPerMeter,
                    y: dragPos.z * pxPerMeter,
                    mountType: undefined,
                    roofId: undefined,
                    wallIndex: undefined,
                 });
                 setDragPos(null);
              }
           }
        }}
      >
        <group position={isDragging ? [-dragPos!.x, 0, -dragPos!.z] : [-cx, 0, -cy]}>
          <Inverter3D inv={{...inv, x: isDragging ? dragPos!.x * pxPerMeter : inv.x, y: isDragging ? dragPos!.z * pxPerMeter : inv.y}} store={store} />
        </group>
      </group>

      {isDragging && dragPos && activeRoof && (
        <DimensionLines3D 
          pxPerMeter={pxPerMeter} 
          dragPos={new THREE.Vector3(dragPos.x, currentElevation, dragPos.z)} 
          vertices={activeRoof.vertices} 
          elevation={currentElevation} 
        />
      )}
    </>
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
  const surfaceHeight = roof ? (roof.baseHeight || 0) + (roof.height ?? 3) + 0.2 : -0.1;

  const w = 0.6;
  const h = 0.8;
  const d = 0.25;

  const finalElevation = inv.elevation !== undefined ? inv.elevation : (surfaceHeight + h / 2);
  const rotationY = inv.rotation !== undefined ? inv.rotation * Math.PI / 180 : (roof?.azimuth !== undefined ? -(roof.azimuth) * Math.PI / 180 : 0);

  return (
    <group 
      position={[x, finalElevation, z]}
      rotation={[0, rotationY, 0]}
    >
      {/* Main Body */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color={store.selectedIds.includes(inv.id) ? "#3b82f6" : "#f8fafc"} roughness={0.5} metalness={0.2} />
      </mesh>
      
      {/* Front Display Panel */}
      <mesh position={[0, 0.1, d / 2 + 0.001]} castShadow receiveShadow>
        <planeGeometry args={[0.2, 0.15]} />
        <meshStandardMaterial color="#000000" roughness={0.2} metalness={0.8} />
      </mesh>
      
      {/* LED Indicator */}
      <mesh position={[-0.05, -0.05, d / 2 + 0.002]} castShadow receiveShadow>
        <circleGeometry args={[0.01, 16]} />
        <meshStandardMaterial color="#22c55e" emissive="#22c55e" emissiveIntensity={0.8} />
      </mesh>

      {/* Side Heat Sinks */}
      <mesh position={[-w / 2 - 0.02, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.04, h - 0.1, d - 0.05]} />
        <meshStandardMaterial color="#404040" roughness={0.8} metalness={0.5} />
      </mesh>
      <mesh position={[w / 2 + 0.02, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.04, h - 0.1, d - 0.05]} />
        <meshStandardMaterial color="#404040" roughness={0.8} metalness={0.5} />
      </mesh>

      {/* Bottom Connectors */}
      <mesh position={[-0.15, -h / 2 - 0.05, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.02, 0.02, 0.1]} />
        <meshStandardMaterial color="#171717" />
      </mesh>
      <mesh position={[0.15, -h / 2 - 0.05, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.02, 0.02, 0.1]} />
        <meshStandardMaterial color="#171717" />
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
  const surfaceHeight = roof ? (roof.baseHeight || 0) + (roof.height ?? 3) + 0.1 : 0.05;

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
