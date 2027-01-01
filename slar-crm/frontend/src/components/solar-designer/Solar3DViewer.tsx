import { useRef, useMemo, useEffect, useState, Suspense } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Html, PerspectiveCamera, Environment, Sky, Stars } from '@react-three/drei';
import * as THREE from 'three';
import { loadSatelliteImage } from '../../utils/satellite';
import { Button, Slider, Typography, Space, Modal, InputNumber, Select as AntSelect } from 'antd';
import { DesktopOutlined, CompressOutlined, EyeOutlined, EyeInvisibleOutlined, AppstoreOutlined, CompassOutlined, CaretDownOutlined } from '@ant-design/icons';
import type { RoofSection } from './RoofMapper';
import type { PanelLayoutResult, PanelPosition } from './PanelLayoutEngine';
import { calculateSunPosition, latlngToMeters } from './PanelLayoutEngine';
import { calculateWireSize } from '../solar-studio/engine/WireSizeCalc';
import { getMercatorMetersPerPixel } from '../solar-studio/utils/geometry';
import { monthlyPoaIrradiation } from '../solar-studio/engine/EnergyYield';

const { Text } = Typography;

function shadingColor(percent: number): THREE.Color {
  if (percent < 10) return new THREE.Color('#4ade80');
  if (percent < 25) return new THREE.Color('#fbbf24');
  return new THREE.Color('#ef4444');
}

// Global wrapper to map 2D (X, Y) to 3D horizontal (X, -Z)
function MapGroup({ children }: { children: React.ReactNode }) {
  // Rotate so that X-Y plane becomes X-Z plane. 
  // +X is East, +Y in 2D is North. With -PI/2 on X:
  // 3D +X = East
  // 3D -Z = North
  // 3D +Y = UP (Z in 2D).
  return (
    <group rotation={[-Math.PI / 2, 0, 0]}>
      {children}
    </group>
  );
}

// ─── Roof Geometry ────────────────────────────────────────────────────────────

export function getSectionElevation(section?: RoofSection): number {
  if (!section) return 0;
  if (section.structureType === 'carport') return 3.0;
  if (section.structureType === 'bike_shelter') return 2.3;
  return 0;
}

function RoofMesh({
  section,
  globalCenter,
  showIrradianceMap,
}: {
  section: RoofSection;
  globalCenter: { lat: number; lng: number };
  showIrradianceMap: boolean;
}) {
  const pts = latlngToMeters(section.polygon, globalCenter);
  if (pts.length < 3) return null;

  const shape = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(pts[0].x, pts[0].y);
    pts.slice(1).forEach(p => s.lineTo(p.x, p.y));
    s.closePath();
    return s;
  }, [pts]);

  const roofGeo = useMemo(() => {
    return new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false });
  }, [shape]);

  // Compute tilt geometry. We rotate the roof plane to simulate tilt.
  // We want to tilt it such that it faces `azimuthDeg`.
  // Azimuth 180 (South) -> faces -Y in 2D. 
  // To face -Y, we lift the +Y edge. Tilted around X axis by -tiltDeg.
  // Wait, ThreeJS rotation order is XYZ. 
  const tiltRad = (section.tiltDeg * Math.PI) / 180;
  // If azimuth is 180, we want to pitch forward.
  // Azimuth 0 = North, 90 = East, 180 = South, 270 = West.
  // In our 2D plane: X is East, Y is North.
  // To tilt facing an arbitrary azimuth, we rotate around an axis perpendicular to azimuth.
  const aziRad = -(section.azimuthDeg * Math.PI) / 180;
  const rotMatrix = new THREE.Matrix4();
  // We rotate to align with azimuth, tilt, then rotate back
  rotMatrix.makeRotationZ(-aziRad);
  rotMatrix.multiply(new THREE.Matrix4().makeRotationX(tiltRad));
  rotMatrix.multiply(new THREE.Matrix4().makeRotationZ(aziRad));

  const euler = new THREE.Euler().setFromRotationMatrix(rotMatrix);

  const annualPoa = useMemo(() => {
    const lat = globalCenter.lat;
    return monthlyPoaIrradiation(lat, section.tiltDeg, section.azimuthDeg).reduce((s, v) => s + v, 0);
  }, [section.tiltDeg, section.azimuthDeg, globalCenter.lat]);

  const elevation = getSectionElevation(section);
  const roofColor = useMemo(() => {
    if (!showIrradianceMap) {
      if (section.structureType === 'carport') return new THREE.Color("#475569");
      if (section.structureType === 'bike_shelter') return new THREE.Color("#334155");
      return new THREE.Color("#c2c7cd");
    }

    const lat = globalCenter.lat;
    const optimalTilt = Math.min(Math.abs(lat), 35);
    const bestAz = lat >= 0 ? 180 : 0;
    const best = monthlyPoaIrradiation(lat, optimalTilt, bestAz).reduce((s, v) => s + v, 0);
    const worst = monthlyPoaIrradiation(lat, optimalTilt, bestAz + 180).reduce((s, v) => s + v, 0);
    const range = Math.max(1, best - worst);

    const stops = [
      [37, 99, 235],   // blue (low)
      [124, 58, 237],  // purple
      [234, 179, 8],   // amber
      [249, 115, 22],  // orange
      [239, 68, 68],   // red (high)
    ];

    const t = Math.max(0, Math.min(1, (annualPoa - worst) / range));
    const seg = t * (stops.length - 1);
    const i = Math.min(Math.floor(seg), stops.length - 2);
    const f = seg - i;
    const [r1, g1, b1] = stops[i];
    const [r2, g2, b2] = stops[i + 1];

    const rgbStr = `rgb(${Math.round(r1 + (r2 - r1) * f)},${Math.round(g1 + (g2 - g1) * f)},${Math.round(b1 + (b2 - b1) * f)})`;
    return new THREE.Color(rgbStr);
  }, [showIrradianceMap, annualPoa, globalCenter.lat, section.structureType]);

  return (
    <group rotation={[euler.x, euler.y, euler.z]} position={[0, 0, elevation]}>
      <mesh geometry={roofGeo} castShadow receiveShadow position={[0, 0, 0]}>
        <meshStandardMaterial 
          color={roofColor} 
          emissive={showIrradianceMap ? roofColor : new THREE.Color("#000000")}
          emissiveIntensity={showIrradianceMap ? 0.95 : 0}
          roughness={showIrradianceMap ? 0.6 : 0.9} 
          metalness={showIrradianceMap ? 0.2 : 0.1} 
        />
      </mesh>
      
      {/* Edge border */}
      <lineSegments geometry={new THREE.EdgesGeometry(roofGeo)}>
        <lineBasicMaterial color="#94a3b8" />
      </lineSegments>

      {/* Canopy Under-beams for Carports and Bike Shelters */}
      {(section.structureType === 'carport' || section.structureType === 'bike_shelter') && pts.map((p1, idx) => {
        const p2 = pts[(idx + 1) % pts.length];
        const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const cx = (p1.x + p2.x) / 2;
        const cy = (p1.y + p2.y) / 2;
        const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
        const isBike = section.structureType === 'bike_shelter';
        return (
          <mesh key={`beam-${idx}`} position={[cx, cy, -0.08]} rotation={[0, 0, angle]} castShadow receiveShadow>
            <boxGeometry args={[len, isBike ? 0.08 : 0.12, isBike ? 0.08 : 0.15]} />
            <meshStandardMaterial color="#475569" metalness={0.6} roughness={0.4} />
          </mesh>
        );
      })}
    </group>
  );
}

// ─── House Body ───────────────────────────────────────────────────────────────

function HouseBody({ section, globalCenter }: { section: RoofSection; globalCenter: { lat: number, lng: number } }) {
  const pts = latlngToMeters(section.polygon, globalCenter);
  if (pts.length < 3) return null;

  // Calculate the tilted plane's normal to find exact z-height at any (x,y)
  const tiltRad = (section.tiltDeg * Math.PI) / 180;
  const aziRad = -(section.azimuthDeg * Math.PI) / 180;
  const rotMatrix = new THREE.Matrix4();
  rotMatrix.makeRotationZ(-aziRad);
  rotMatrix.multiply(new THREE.Matrix4().makeRotationX(tiltRad));
  rotMatrix.multiply(new THREE.Matrix4().makeRotationZ(aziRad));

  const normal = new THREE.Vector3(0, 0, 1).applyMatrix4(rotMatrix);
  
  // Plane equation: n.x*x + n.y*y + n.z*z = 0 (since it pivots around origin 0,0,0)
  const getZ = (x: number, y: number) => {
    return -(normal.x * x + normal.y * y) / normal.z;
  };

  const vertices: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];

    const z1 = getZ(p1.x, p1.y);
    const z2 = getZ(p2.x, p2.y);

    const baseIdx = vertices.length / 3;

    // Wall quadrilateral vertices
    // V0: Top-Left (p1 at roof height)
    vertices.push(p1.x, p1.y, z1);
    // V1: Bottom-Left (p1 at ground)
    vertices.push(p1.x, p1.y, -10);
    // V2: Bottom-Right (p2 at ground)
    vertices.push(p2.x, p2.y, -10);
    // V3: Top-Right (p2 at roof height)
    vertices.push(p2.x, p2.y, z2);

    // Two triangles per wall
    indices.push(baseIdx, baseIdx + 1, baseIdx + 2);
    indices.push(baseIdx, baseIdx + 2, baseIdx + 3);
  }

  const geo = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }, [pts, tiltRad, aziRad]);

  return (
    <mesh geometry={geo} castShadow receiveShadow>
      <meshStandardMaterial color="#f0f2f5" roughness={0.9} metalness={0.0} side={THREE.DoubleSide} />
    </mesh>
  );
}

// ─── Carport & Bike Shelter Bodies ────────────────────────────────────────────

function CarportBody({ section, globalCenter }: { section: RoofSection; globalCenter: { lat: number; lng: number } }) {
  const pts = latlngToMeters(section.polygon, globalCenter);
  if (pts.length < 3) return null;

  const elevation = getSectionElevation(section);
  const tiltRad = (section.tiltDeg * Math.PI) / 180;
  const aziRad = -(section.azimuthDeg * Math.PI) / 180;
  const rotMatrix = new THREE.Matrix4();
  rotMatrix.makeRotationZ(-aziRad);
  rotMatrix.multiply(new THREE.Matrix4().makeRotationX(tiltRad));
  rotMatrix.multiply(new THREE.Matrix4().makeRotationZ(aziRad));

  const normal = new THREE.Vector3(0, 0, 1).applyMatrix4(rotMatrix);
  const getZ = (x: number, y: number) => {
    return -(normal.x * x + normal.y * y) / normal.z + elevation;
  };

  const isBike = section.structureType === 'bike_shelter';
  const pillarRadius = isBike ? 0.08 : 0.15;

  const centerX = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const centerY = pts.reduce((s, p) => s + p.y, 0) / pts.length;

  return (
    <group>
      {/* Support Pillars at vertices */}
      {pts.map((p, idx) => {
        const topZ = getZ(p.x, p.y);
        const bottomZ = -0.1;
        const height = Math.max(0.1, topZ - bottomZ);
        const midZ = (topZ + bottomZ) / 2;
        return (
          <mesh key={`pillar-${idx}`} position={[p.x, p.y, midZ]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[pillarRadius, pillarRadius, height, 16]} />
            <meshStandardMaterial color={isBike ? "#475569" : "#334155"} metalness={0.7} roughness={0.3} />
          </mesh>
        );
      })}

      {/* Bike Rack Hoops on the ground for bike shelters */}
      {isBike && [-1.2, -0.4, 0.4, 1.2].map((offset, idx) => (
        <mesh key={`hoop-${idx}`} position={[centerX + offset, centerY, 0.35]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
          <torusGeometry args={[0.35, 0.04, 12, 24, Math.PI]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.8} roughness={0.2} />
        </mesh>
      ))}
    </group>
  );
}

// ─── Solar Panel Mesh ─────────────────────────────────────────────────────────

function SolarPanel({ panel, pw, ph, showShading, tiltDeg, azimuthDeg, elevation = 0, onClick }: {
  panel: PanelPosition;
  pw: number;
  ph: number;
  showShading: boolean;
  tiltDeg: number;
  azimuthDeg: number;
  elevation?: number;
  onClick?: (id: number) => void;
}) {
  const [hovered, setHovered] = useState(false);

  const baseColor = useMemo(() => {
    if (showShading) return shadingColor(panel.shadingPercent);
    return new THREE.Color('#000000');
  }, [showShading, panel.shadingPercent]);

  const emissiveColor = useMemo(() => {
    if (hovered) return new THREE.Color('#fbbf24');
    if (showShading) return baseColor;
    return new THREE.Color('#000000');
  }, [hovered, showShading, baseColor]);

  const emissiveIntensity = useMemo(() => {
    if (hovered) return 0.2;
    if (showShading) return 0.85;
    return 0;
  }, [hovered, showShading]);

  // Height above the roof plane
  const mountHeight = 0.15; 
  
  // Calculate roof tilt rotation
  const tiltRad = (tiltDeg * Math.PI) / 180;
  const aziRad = -(azimuthDeg * Math.PI) / 180;
  const rotMatrix = new THREE.Matrix4();
  rotMatrix.makeRotationZ(-aziRad);
  rotMatrix.multiply(new THREE.Matrix4().makeRotationX(tiltRad));
  rotMatrix.multiply(new THREE.Matrix4().makeRotationZ(aziRad));
  const planeEuler = new THREE.Euler().setFromRotationMatrix(rotMatrix);

  // In PanelLayoutEngine, orientation ('PORTRAIT'/'LANDSCAPE') swaps pw and ph.
  // The panels are ALWAYS laid out axis-aligned to the grid rotated by azimuth.
  // We need to rotate the individual panel around Z to face the azimuth correctly.
  
  return (
    <group rotation={[planeEuler.x, planeEuler.y, planeEuler.z]} position={[0, 0, elevation]}>
      <group 
        position={[panel.x, panel.y, mountHeight]} 
        rotation={[0, 0, -aziRad]} // Rotate flat panel to align with azimuth layout grid
      >
        {/* Mounting Rails */}
        <mesh position={[0, -ph * 0.25, -0.05]} castShadow receiveShadow>
          <boxGeometry args={[pw * 0.9, 0.05, 0.1]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.6} roughness={0.4} />
        </mesh>
        <mesh position={[0, ph * 0.25, -0.05]} castShadow receiveShadow>
          <boxGeometry args={[pw * 0.9, 0.05, 0.1]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.6} roughness={0.4} />
        </mesh>

        {/* Panel Frame */}
        <mesh position={[0, 0, 0]} castShadow receiveShadow>
          <boxGeometry args={[pw, ph, 0.04]} />
          <meshStandardMaterial color="#d1d5db" metalness={0.8} roughness={0.2} />
        </mesh>

        {/* Solar Cells */}
        <mesh
          position={[0, 0, 0.021]} 
          onPointerOver={(e) => { e.stopPropagation(); setHovered(true); }}
          onPointerOut={(e) => { e.stopPropagation(); setHovered(false); }}
          onClick={(e) => { e.stopPropagation(); onClick?.(panel.id); }}
        >
          <boxGeometry args={[pw - 0.04, ph - 0.04, 0.002]} />
          <meshPhysicalMaterial
            color={baseColor}
            metalness={0.6}
            roughness={0.1}
            clearcoat={1.0}
            emissive={emissiveColor}
            emissiveIntensity={emissiveIntensity}
          />
        </mesh>

        {/* Grid lines */}
        <lineSegments position={[0, 0, 0.023]}>
          <edgesGeometry args={[new THREE.BoxGeometry(pw - 0.04, ph - 0.04, 0.001)]} />
          <lineBasicMaterial color={showShading ? '#ffffff' : '#262626'} transparent opacity={0.6} />
        </lineSegments>

        {hovered && (
          <Html distanceFactor={15} position={[0, 0, 0.5]}>
            <div className="bg-black/95 text-white rounded-lg px-3 py-2 text-xs shadow-xl border border-neutral-800/50 backdrop-blur-md">
              <div className="font-bold text-neutral-300 mb-1">Panel #{panel.id + 1}</div>
              <div>String: {panel.stringId + 1}</div>
              <div>R{panel.row + 1}, C{panel.col + 1}</div>
              {showShading && (
                <div className={panel.shadingPercent > 25 ? 'text-red-400 font-bold' : panel.shadingPercent > 10 ? 'text-yellow-400' : 'text-green-400'}>
                  Shading: {panel.shadingPercent}%
                </div>
              )}
            </div>
          </Html>
        )}
      </group>
    </group>
  );
}

// ─── Sun Sphere ───────────────────────────────────────────────────────────────

function SunLight({ hour, date, isRaining }: { hour: number; date: Date; isRaining: boolean }) {
  const lightRef = useRef<THREE.DirectionalLight>(null!);
  const [target] = useState(() => new THREE.Object3D());

  const sunPos = useMemo(() => {
    const pos = calculateSunPosition(date, hour);
    const el = (pos.elevationDeg * Math.PI) / 180;
    // Map bearing (North = 0) to 3D space: North is -Z, East is +X.
    const az = (pos.azimuthDeg * Math.PI) / 180;
    const r = 80;
    // In our scene, +Y is UP. 
    // +X is East, -Z is North.
    // Standard spherical coordinates for bearing:
    return new THREE.Vector3(
      r * Math.cos(el) * Math.sin(az), // X (East)
      r * Math.sin(el),                // Y (Up)
      -r * Math.cos(el) * Math.cos(az) // Z (-North)
    );
  }, [hour, date]);

  useFrame(({ scene }) => {
    if (lightRef.current) {
      if (!scene.children.includes(target)) scene.add(target);
      target.position.set(0, 0, 0);
      lightRef.current.position.copy(sunPos);
      lightRef.current.target = target;
      lightRef.current.target.updateMatrixWorld();
    }
  });

  const baseIntensity = sunPos.y > 0 ? Math.min(sunPos.y / 10, 1) * 2.5 : 0;
  const intensity = isRaining ? baseIntensity * 0.15 : baseIntensity;

  return (
    <>
      <directionalLight
        ref={lightRef}
        castShadow
        intensity={intensity}
        color="#fff5e6"
        shadow-mapSize={[4096, 4096]}
        shadow-bias={-0.0005}
      />
      {sunPos.y > 0 && !isRaining && (
        <mesh position={sunPos}>
          <sphereGeometry args={[2.5, 32, 32]} />
          <meshBasicMaterial color="#fbbf24" />
        </mesh>
      )}
    </>
  );
}

// ─── Rain Particle System ──────────────────────────────────────────────────────

function Rain() {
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

    for (let i = 0; i < count; i++) {
      // Fall down
      arr[i * 3 + 1] -= velocities[i] * dt;
      // Add a bit of wind drift (slanted rain looks way more realistic!)
      arr[i * 3] += 1.5 * dt; // slight drift in +X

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

// ─── Ground Plane ─────────────────────────────────────────────────────────────

// Zoom level used for the satellite tile. Must be used to derive the real-world
// ground size so the imagery lines up 1:1 with the building footprint (which is
// built in true meters via latlngToMeters). A mismatch here is what makes the
// roof appear detached / floating above the map.
const GROUND_ZOOM = 20;
const GROUND_TILE_PX = 640;

function Ground({ lat, lng }: { lat: number; lng: number }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    if (!lat || !lng) return;
    let active = true;
    loadSatelliteImage(lat, lng, GROUND_ZOOM, GROUND_TILE_PX)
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

  // Derive the real-world coverage of the satellite tile so the texture aligns
  // with the building geometry. The map is centered on `globalCenter`, which is
  // also the origin of the building geometry, so the plane sits exactly beneath
  // and around the roof footprint.
  const groundSizeM = useMemo(() => {
    if (!lat) return 100;
    return GROUND_TILE_PX * getMercatorMetersPerPixel(lat, GROUND_ZOOM);
  }, [lat]);

  return (
    // Sit flush just below the building base (y = 0) so the roof reads as planted
    // on the ground rather than hovering above it.
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
      <planeGeometry args={[groundSizeM, groundSizeM, 128, 128]} />
      {texture ? (
        <meshStandardMaterial map={texture} roughness={1} metalness={0} />
      ) : (
        <meshStandardMaterial color="#9ca3af" roughness={1} metalness={0} />
      )}
    </mesh>
  );
}

// ─── Main 3D Viewer ───────────────────────────────────────────────────────────

export interface Solar3DViewerProps {
  roofSections: RoofSection[];
  panelLayout: PanelLayoutResult;
  panelWidthM?: number;
  panelHeightM?: number;
  sunDate?: Date;
  showShading?: boolean;
  onPanelClick?: (panelId: number) => void;
}

export default function Solar3DViewer({
  roofSections,
  panelLayout,
  panelWidthM = 1.134,
  panelHeightM = 2.278,
  sunDate,
  showShading = false,
  onPanelClick,
}: Solar3DViewerProps) {
  const [hour, setHour] = useState(12);
  const [activeDate, setActiveDate] = useState<Date>(sunDate || new Date());
  const [viewMode, setViewMode] = useState<'perspective' | 'top'>('perspective');
  const [showHouse, setShowHouse] = useState(true);
  const [localShowShading, setLocalShowShading] = useState(showShading);
  const [showIrradianceMap, setShowIrradianceMap] = useState(false);
  const [isRaining, setIsRaining] = useState(false);

  useEffect(() => {
    setLocalShowShading(showShading);
  }, [showShading]);

  // WireSize Calculator State
  const [isWireSizeModalOpen, setIsWireSizeModalOpen] = useState(false);
  const [wireLen, setWireLen] = useState(10);
  const [cableType, setCableType] = useState<'copper' | 'aluminium'>('copper');
  const [voc, setVoc] = useState(500);
  const [isc, setIsc] = useState(13);

  const wireSizeResult = useMemo(() => calculateWireSize({
    stringVoltageVoc: voc,
    stringCurrentIsc: isc,
    // Voltage drop must use Impp (operating current), not Isc (fault current).
    // Typical mono-PERC Impp ≈ 0.94 × Isc; without a separate UI input this is
    // a good-faith estimate that keeps the result IEC-compliant.
    stringCurrentImpp: isc * 0.94,
    wireLengthM: wireLen,
    cableType,
  }), [voc, isc, wireLen, cableType]);

  const controlsRef = useRef<any>(null);

  const handleRecenter = () => {
    if (controlsRef.current) {
      controlsRef.current.reset();
      controlsRef.current.target.set(0, 0, 0);
    }
  };

  const globalCenter = useMemo(() => {
    if (!roofSections || roofSections.length === 0) return { lat: 0, lng: 0 };
    const firstPoly = roofSections[0].polygon;
    if (!firstPoly || firstPoly.length === 0) return { lat: 0, lng: 0 };
    const lat = firstPoly.reduce((s, p) => s + p.lat, 0) / firstPoly.length;
    const lng = firstPoly.reduce((s, p) => s + p.lng, 0) / firstPoly.length;
    return { lat, lng };
  }, [roofSections]);

  const sunPosVector = useMemo(() => {
    const pos = calculateSunPosition(activeDate, hour);
    const el = (pos.elevationDeg * Math.PI) / 180;
    const az = (pos.azimuthDeg * Math.PI) / 180;
    const r = 80;
    return new THREE.Vector3(
      r * Math.cos(el) * Math.sin(az),
      r * Math.sin(el),
      -r * Math.cos(el) * Math.cos(az)
    );
  }, [hour, activeDate]);

  const elevation = useMemo(() => {
    return calculateSunPosition(activeDate, hour).elevationDeg;
  }, [hour, activeDate]);

  const isDay = useMemo(() => {
    return elevation > -0.5;
  }, [elevation]);

  const cameraPos: [number, number, number] = viewMode === 'top' ? [0, 40, 0.1] : [15, 25, 30];

  const setDatePreset = (preset: 'today' | 'winter' | 'summer') => {
    const year = new Date().getFullYear();
    if (preset === 'today') setActiveDate(new Date());
    else if (preset === 'winter') setActiveDate(new Date(year, 11, 21));
    else setActiveDate(new Date(year, 5, 21));
  };

  const systemKw = (panelLayout.count * panelWidthM * panelHeightM * 200) / 1000;

  return (
    <div className="relative w-full rounded-2xl overflow-hidden shadow-2xl border border-transparent" style={{ height: '700px' }}>
      <div className="absolute top-4 left-4 z-10 flex flex-wrap gap-2">
        <div className="bg-apple-cardLight dark:bg-apple-cardDark/90 backdrop-blur-md rounded-lg shadow-sm px-4 py-2 flex gap-3 items-center">
          <Text className="text-xs font-semibold uppercase text-apple-textMuted">Date:</Text>
          <div className="flex gap-1">
            <Button size="small" type="text" onClick={() => setDatePreset('today')}>Today</Button>
            <Button size="small" type="text" className="text-neutral-200" onClick={() => setDatePreset('winter')}>Winter ❄️</Button>
            <Button size="small" type="text" className="text-orange-600" onClick={() => setDatePreset('summer')}>Summer ☀️</Button>
          </div>
        </div>
        <div className="bg-apple-cardLight dark:bg-apple-cardDark/90 backdrop-blur-md rounded-lg shadow-sm px-4 py-2 flex gap-2">
          <Button size="small" icon={<DesktopOutlined />} onClick={() => setViewMode(v => v === 'top' ? 'perspective' : 'top')}>
            {viewMode === 'top' ? '3D View' : 'Top View'}
          </Button>
          <Button size="small" onClick={() => setShowHouse(h => !h)}>
            {showHouse ? 'Hide House' : 'Show House'}
          </Button>
          <Button 
            size="small" 
            style={{
              background: isRaining ? '#3b82f6' : 'transparent',
              color: isRaining ? '#ffffff' : 'inherit',
              border: isRaining ? 'none' : '1px solid #d9d9d9',
            }}
            onClick={() => setIsRaining(!isRaining)}
          >
            {isRaining ? 'Clear Sky ☀️' : 'Simulate Rain 🌧️'}
          </Button>
        </div>
      </div>

      <div className="absolute top-4 right-4 z-10 bg-black/90 text-white rounded-xl p-4 text-sm shadow-2xl">
        <div className="font-bold text-neutral-200 mb-3 border-b border-neutral-800 pb-2">System Details</div>
        <div className="flex justify-between w-40 mb-1"><span className="text-apple-gray">Panels</span><strong>{panelLayout.count}</strong></div>
        <div className="flex justify-between w-40 mb-1"><span className="text-apple-gray">Capacity</span><strong className="text-green-400">{systemKw.toFixed(1)} kW</strong></div>
        <div className="flex justify-between w-40 mb-1"><span className="text-apple-gray">Efficiency</span><strong className="text-indigo-400">{Math.round(panelLayout.layoutEfficiency * 100)}%</strong></div>
      </div>

      {/* Left Sidebar Tools */}
      <div className="absolute top-1/3 left-4 z-10 flex flex-col gap-3">
        <Button 
          className="bg-[#3D4044] border-0 text-white font-medium hover:bg-[#4E5155] shadow-lg flex items-center justify-center h-10 w-44 rounded-md"
          onClick={() => setIsWireSizeModalOpen(true)}
        >
          WireSize Calculator
        </Button>
        <Button 
          className="font-medium shadow-lg flex items-center justify-center h-10 w-44 rounded-md border-0"
          style={{
            background: showIrradianceMap ? '#f59e0b' : '#3D4044',
            color: showIrradianceMap ? '#0f1117' : '#ffffff',
          }}
          onClick={() => {
            setShowIrradianceMap(!showIrradianceMap);
          }}
        >
          Irradiance Map
        </Button>
        <Button 
          className="font-medium shadow-lg flex items-center justify-center h-10 w-44 rounded-md border-0"
          style={{
            background: localShowShading ? '#f59e0b' : '#3D4044',
            color: localShowShading ? '#0f1117' : '#ffffff',
          }}
          onClick={() => {
            setLocalShowShading(!localShowShading);
          }}
        >
          Solar Access
        </Button>
      </div>

      {/* Floating Legends */}
      <div className="absolute top-44 right-4 z-10 flex flex-col gap-3">
        {showIrradianceMap && (
          <div className="bg-black/90 text-white rounded-xl p-4 text-xs shadow-2xl border border-neutral-800 w-48 animate-fade-in">
            <div className="font-bold text-orange-400 mb-2 border-b border-neutral-800 pb-1">
              ☀ Roof Irradiance (kWh/m²/yr)
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <div className="w-3.5 h-3.5 rounded bg-[#ef4444]" />
                <span>Excellent (&gt;2000)</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3.5 h-3.5 rounded bg-[#f97316]" />
                <span>Very Good (1700-2000)</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3.5 h-3.5 rounded bg-[#eab308]" />
                <span>Good (1400-1700)</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3.5 h-3.5 rounded bg-[#7c3aed]" />
                <span>Moderate (1000-1400)</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3.5 h-3.5 rounded bg-[#2563eb]" />
                <span>Low (&lt;1000)</span>
              </div>
            </div>
          </div>
        )}
        {localShowShading && (
          <div className="bg-black/90 text-white rounded-xl p-4 text-xs shadow-2xl border border-neutral-800 w-48 animate-fade-in">
            <div className="font-bold text-yellow-500 mb-2 border-b border-neutral-800 pb-1">
              ⚡ Solar Access / Shading
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <div className="w-3.5 h-3.5 rounded bg-[#4ade80]" />
                <span>&lt; 10% Shading (Excellent)</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3.5 h-3.5 rounded bg-[#fbbf24]" />
                <span>10% - 25% Shading (Moderate)</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3.5 h-3.5 rounded bg-[#ef4444]" />
                <span>&gt; 25% Shading (Poor)</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 w-[400px]">
        <div className="bg-apple-cardLight dark:bg-apple-cardDark/95 rounded-2xl shadow-xl p-4">
          <div className="flex justify-between text-xs text-apple-gray font-semibold mb-2">
            <span>6 AM</span><span className="text-apple-textLight dark:text-apple-textDark">{hour < 12 ? `${hour} AM` : hour === 12 ? '12 PM' : `${hour - 12} PM`}</span><span>6 PM</span>
          </div>
          <Slider min={6} max={18} value={hour} onChange={setHour} step={0.5} />
        </div>
      </div>

      {/* Bottom Interface Controls */}
      <div className="absolute bottom-6 left-4 z-10 flex gap-2">
        <Button className="bg-white text-gray-800 font-semibold border border-gray-200 shadow hover:bg-gray-50 flex items-center justify-center h-10 rounded px-4">
          <Space>
            <AppstoreOutlined />
            Dual Map
          </Space>
        </Button>
        <Button className="bg-white text-gray-800 font-semibold border border-gray-200 shadow hover:bg-gray-50 flex items-center justify-center h-10 rounded px-4">
          <Space>
            <CompressOutlined />
            Resize
          </Space>
        </Button>
        <Button className="bg-white text-gray-800 font-semibold border border-gray-200 shadow hover:bg-gray-50 flex items-center justify-center h-10 rounded px-4">
          <Space>
            <EyeOutlined />
            Google
            <CaretDownOutlined className="text-[10px] ml-1" />
          </Space>
        </Button>
        <Button className="bg-white text-gray-800 font-semibold border border-gray-200 shadow hover:bg-gray-50 flex items-center justify-center h-10 rounded px-4">
          <Space>
            <EyeInvisibleOutlined />
            GoogleSolar3D
            <CaretDownOutlined className="text-[10px] ml-1" />
          </Space>
        </Button>
        <Button 
          type="primary"
          className="bg-neutral-900 font-semibold shadow hover:bg-neutral-900 flex items-center justify-center h-10 rounded px-4"
          onClick={handleRecenter}
        >
          <Space>
            <CompassOutlined />
            Recenter Map
          </Space>
        </Button>
      </div>

      <Canvas shadows dpr={[1, 2]} gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}>
        <Environment preset="city" />
        {isDay ? (
          <Sky 
            sunPosition={isRaining ? [0, -10, 0] : [sunPosVector.x, sunPosVector.y, sunPosVector.z]} 
            inclination={0.2} 
            azimuth={0.25} 
            rayleigh={isRaining ? 8 : (elevation < 8 ? 3 : 1.5)} 
            turbidity={isRaining ? 20 : (elevation < 8 ? 12 : 5)} 
            mieCoefficient={isRaining ? 0.05 : 0.005} 
          />
        ) : (
          !isRaining && <Stars radius={300} depth={60} count={4000} factor={6} saturation={0} fade speed={0.5} />
        )}
        <PerspectiveCamera makeDefault fov={45} position={cameraPos} />
        <OrbitControls ref={controlsRef} enablePan enableZoom enableRotate maxPolarAngle={Math.PI / 2 - 0.05} minDistance={20} maxDistance={150} />
        {isDay ? (
          isRaining ? (
            <>
              <ambientLight intensity={0.25} color="#7f8c9d" />
              <hemisphereLight color="#7f8c9d" groundColor="#334155" intensity={0.2} />
            </>
          ) : (
            <ambientLight intensity={0.4} />
          )
        ) : (
          isRaining ? (
            <>
              <ambientLight intensity={0.12} color="#0f172a" />
              <hemisphereLight color="#0f172a" groundColor="#020617" intensity={0.15} />
            </>
          ) : (
            <>
              <ambientLight intensity={0.2} color="#1e293b" />
              <hemisphereLight color="#1e293b" groundColor="#0f172a" intensity={0.3} />
            </>
          )
        )}
        <SunLight hour={hour} date={activeDate} isRaining={isRaining} />
        {isRaining && <Rain />}
        <Suspense fallback={null}>
          <MapGroup>
            {roofSections.map(section => (
              <RoofMesh 
                key={section.id} 
                section={section} 
                globalCenter={globalCenter} 
                showIrradianceMap={showIrradianceMap}
              />
            ))}
            {showHouse && roofSections.map(section => {
              const type = section.structureType || 'roof';
              if (type === 'carport' || type === 'bike_shelter') {
                return <CarportBody key={`structure-${section.id}`} section={section} globalCenter={globalCenter} />;
              }
              return <HouseBody key={`house-${section.id}`} section={section} globalCenter={globalCenter} />;
            })}
            {panelLayout.panels.map(panel => {
              const sec = roofSections.find(s => s.id === panel.sectionId) || roofSections[0];
              const tilt = panel.tiltDeg ?? sec?.tiltDeg ?? 0;
              const azimuth = panel.azimuthDeg ?? sec?.azimuthDeg ?? 0;
              const elev = panel.elevation ?? getSectionElevation(sec);
              return (
                <SolarPanel
                  key={panel.id}
                  panel={panel}
                  pw={panelWidthM}
                  ph={panelHeightM}
                  showShading={localShowShading}
                  tiltDeg={tilt}
                  azimuthDeg={azimuth}
                  elevation={elev}
                  onClick={onPanelClick}
                />
              );
            })}
          </MapGroup>
        </Suspense>
        <Suspense fallback={null}>
          <Ground lat={globalCenter.lat} lng={globalCenter.lng} />
        </Suspense>
        <gridHelper args={[100, 100, '#64748b', '#cbd5e1']} position={[0, -0.15, 0]} />
      </Canvas>

      <Modal
        title="Wire Size Calculator"
        open={isWireSizeModalOpen}
        onCancel={() => setIsWireSizeModalOpen(false)}
        footer={null}
      >
        <div className="flex flex-col gap-4 py-4">
          <div className="flex items-center justify-between">
            <span className="text-gray-600">String Voltage (Voc)</span>
            <InputNumber value={voc} onChange={(v) => setVoc(v || 0)} addonAfter="V" />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-gray-600">String Current (Isc)</span>
            <InputNumber value={isc} onChange={(v) => setIsc(v || 0)} addonAfter="A" />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-gray-600">Wire Length</span>
            <InputNumber value={wireLen} onChange={(v) => setWireLen(v || 0)} addonAfter="m" />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-gray-600">Cable Type</span>
            <AntSelect value={cableType} onChange={(v) => setCableType(v)} style={{ width: 120 }}>
              <AntSelect.Option value="copper">Copper</AntSelect.Option>
              <AntSelect.Option value="aluminium">Aluminium</AntSelect.Option>
            </AntSelect>
          </div>
          
          <div className="mt-4 p-4 bg-gray-50 rounded-lg border border-gray-200">
            <div className="flex justify-between mb-2">
              <span className="text-gray-600">Min Area (VD)</span>
              <strong className="text-gray-800">{wireSizeResult.minCrossSectionMm2} mm²</strong>
            </div>
            <div className="flex justify-between mb-2">
              <span className="text-gray-600">Req. Ampacity</span>
              <strong className="text-gray-800">{wireSizeResult.requiredAmpacityA} A (Derate {wireSizeResult.deratingFactor})</strong>
            </div>
            <div className="flex justify-between mb-2">
              <span className="text-gray-600">Recommended</span>
              <strong className="text-green-600">{wireSizeResult.recommendedSizeMm2} mm²</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Voltage Drop</span>
              <span className="text-gray-800">{wireSizeResult.voltageDrop}V ({wireSizeResult.voltageDropPercent}%)</span>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

