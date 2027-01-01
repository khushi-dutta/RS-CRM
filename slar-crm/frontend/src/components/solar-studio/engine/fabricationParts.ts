// =============================================================================
// fabricationParts — turn an as-built StructuralAssembly into fabrication parts
//
// The mounting engine (`MountingStructureEngine.generateStructure`) produces the
// real 3D members, their profiles and a capacity-designed connection schedule.
// It does NOT model individual bolt holes/slots. This module derives, per
// fabricated member type actually present in the assembly, a part descriptor
// carrying its section, representative length, quantity and a *standards-based*
// hole/slot schedule synthesised from:
//   • real bolt diameters + bolts-per-connection (report.connections.boltGroups)
//   • IS 800 end/edge distances (≥ 1.5·d0, and a 25 mm practical minimum)
//   • support spacing (config.legSpacingM) and the engine's purlin stations
//
// The synthesis is documented as such — it yields a fabrication-shop-legible
// drawing, not a claim that the holes were structurally optimised individually.
// =============================================================================

import type {
  StructuralAssembly,
  StructuralMember,
  StructuralMemberType,
  MountingConfig,
  ModuleSpec,
  DesignSubArray,
  ProfileConfig,
  BoltGroupDesign,
} from '../store/types';
import { profileFromMember } from './SvgDraw';

export interface FabHole {
  /** Distance along the part's length axis, mm from the left end. */
  atMm: number;
  kind: 'hole' | 'slot';
  diaMm: number;
  /** Slot elongation (mm) along the length axis; 0 for a plain hole. */
  slotLenMm: number;
  note?: string;
}

export interface FabricationPart {
  partNo: number;
  name: string;
  role: string;
  profile: ProfileConfig;
  profileLabel: string;
  lengthMm: number;
  qty: number;
  material: string;
  holes: FabHole[];
  notes: string[];
}

/** Fabricated (cut-to-length steel) member types that get a part sheet. */
const FAB_ROLE_ORDER: StructuralMemberType[] = ['column', 'rafter', 'purlin', 'rail', 'brace', 'torque_tube', 'crossbeam'];

const ROLE_NAME: Record<string, string> = {
  column: 'Column Post',
  rafter: 'Rafter',
  purlin: 'Purlin',
  rail: 'Module Rail',
  brace: 'Bracing',
  torque_tube: 'Torque Tube',
  crossbeam: 'Crossbeam',
};

const MATERIAL_LABEL: Record<string, string> = {
  steel_galv: 'Pre-Galvanized Steel (IS 4759, 275 GSM)',
  aluminum: 'Aluminium Alloy 6063-T6',
  stainless: 'Stainless Steel SS304',
  concrete: 'RCC',
};

function dist(m: StructuralMember): number {
  return Math.hypot(m.end[0] - m.start[0], m.end[1] - m.start[1], m.end[2] - m.start[2]);
}

function boltDia(groups: BoltGroupDesign[] | undefined, conn: BoltGroupDesign['connection'], fallback: number): { dia: number; n: number; grade: string } {
  const g = groups?.find(x => x.connection === conn);
  return { dia: g?.diameterMm ?? fallback, n: g?.boltsPerConnection ?? 2, grade: g?.grade ?? '8.8' };
}

/** IS 800 practical end/edge distance for a bolt of nominal diameter d (mm). */
function endDistance(d: number): number {
  return Math.max(25, Math.round(1.5 * (d + 2)));
}

function profileLabel(p: ProfileConfig): string {
  const d = p.dimensionsMm;
  const t = p.thicknessMm;
  switch (p.profile) {
    case 'c_channel': return `C-Channel ${d.width}×${d.height}×${t}`;
    // Overall width (crown + both lips) — must match the BOM section-size convention.
    case 'hat_channel': return `Hat ${(d.topWidth || 0) + 2 * (d.bottomLip || 0)}×${d.height}×${d.bottomLip}×${t}`;
    case 'shs': return `SHS ${d.width}×${d.height}×${t}`;
    case 'chs': return `CHS ⌀${d.diameter}×${t}`;
    case 'l_angle': return `Angle ${d.leg1}×${d.leg2}×${t}`;
    default: return `${p.profile} ${t}mm`;
  }
}

/**
 * Derive one fabrication part per steel member type present in the assembly.
 * `config.legSpacingM` and the module footprint drive support/fixing stations.
 */
export function deriveFabricationParts(
  assembly: StructuralAssembly,
  config: MountingConfig,
  moduleSpec: ModuleSpec,
  subArray: DesignSubArray,
): FabricationPart[] {
  const groups = assembly.structuralReport?.connections?.boltGroups;
  const clampDia = 12; // module clamp bolt (standard M12)

  // Group members by (type, section, length): distinct fabricated lengths of the
  // same role become distinct part sheets (e.g. front vs back column, or the
  // Tata-style Purlin-1 vs Purlin-2), each with its own quantity.
  const LEN_BUCKET_MM = 10; // merge lengths within 10 mm (fabrication rounding)
  const map = new Map<string, { type: StructuralMemberType; rep: StructuralMember; maxLen: number; count: number }>();
  for (const m of assembly.members) {
    if (!FAB_ROLE_ORDER.includes(m.type)) continue;
    const len = dist(m);
    const secSig = `${m.profile ?? 'x'}:${Math.round(m.sectionW * 1000)}x${Math.round(m.sectionH * 1000)}x${m.thicknessMm ?? 0}`;
    const bucket = Math.round((len * 1000) / LEN_BUCKET_MM) * LEN_BUCKET_MM;
    const key = `${m.type}|${secSig}|${bucket}`;
    const prev = map.get(key);
    if (!prev) map.set(key, { type: m.type, rep: m, maxLen: len, count: 1 });
    else { prev.count += 1; if (len > prev.maxLen) { prev.maxLen = len; prev.rep = m; } }
  }

  // Order by role, then longest first; number variants within a role.
  const grouped = [...map.values()]
    .filter(g => Math.round(g.maxLen * 1000) >= 10)
    .sort((a, b) => FAB_ROLE_ORDER.indexOf(a.type) - FAB_ROLE_ORDER.indexOf(b.type) || b.maxLen - a.maxLen);
  const roleTotal = new Map<StructuralMemberType, number>();
  for (const g of grouped) roleTotal.set(g.type, (roleTotal.get(g.type) || 0) + 1);

  const legSpanMm = Math.max(500, config.legSpacingM * 1000);
  const roleSeen = new Map<StructuralMemberType, number>();
  const parts: FabricationPart[] = [];

  grouped.forEach((g, i) => {
    const lengthMm = Math.round(g.maxLen * 1000);
    const idx = (roleSeen.get(g.type) || 0) + 1;
    roleSeen.set(g.type, idx);
    const multi = (roleTotal.get(g.type) || 1) > 1;
    const profile = profileFromMember(g.rep);
    parts.push({
      partNo: i + 1,
      name: multi ? `${ROLE_NAME[g.type] || g.type} ${idx}` : (ROLE_NAME[g.type] || g.type),
      role: g.type,
      profile,
      profileLabel: profileLabel(profile),
      lengthMm,
      qty: g.count,
      material: MATERIAL_LABEL[g.rep.material] || g.rep.material,
      holes: memberHoles(g.rep, g.type, lengthMm, moduleSpec, subArray, clampDia)
        ?? holeSchedule(g.type, lengthMm, legSpanMm, moduleSpec, subArray, groups, clampDia),
      notes: partNotes(g.type),
    });
  });

  return parts;
}

/**
 * Engineered hole schedule read straight off the member (stamped by
 * `assignMemberHoles` in the structural engine at true joint intersections).
 * Module-clamp slots are standard hardware at module pitch, so they are merged
 * on top for purlins/rails. Returns null when the member carries no holes,
 * letting the standards-based synthesis take over (legacy assemblies).
 */
function memberHoles(
  rep: StructuralMember,
  role: string,
  lengthMm: number,
  moduleSpec: ModuleSpec,
  subArray: DesignSubArray,
  clampDia: number,
): FabHole[] | null {
  if (!rep.holes || rep.holes.length === 0) return null;
  const holes: FabHole[] = rep.holes.map(h => ({
    atMm: h.atMm,
    kind: h.kind,
    diaMm: h.diameterMm,
    slotLenMm: h.slotLengthMm ?? 0,
    note: PURPOSE_LABEL[h.purpose] || h.purpose.replace(/_/g, ' '),
  }));
  if (role === 'purlin' || role === 'rail') {
    const modPitchMm = (subArray.orientation === 'landscape' ? moduleSpec.lengthMm : moduleSpec.widthMm) + 20;
    const nMods = Math.max(1, Math.floor(lengthMm / modPitchMm));
    for (let i = 1; i < nMods; i++) {
      holes.push({ atMm: i * modPitchMm, kind: 'slot', diaMm: clampDia + 2, slotLenMm: 20, note: 'Module clamp' });
    }
  }
  return dedupe(holes, lengthMm);
}

const PURPOSE_LABEL: Record<string, string> = {
  base_plate: 'Base plate anchor',
  rafter_to_column: 'Rafter-column connection',
  purlin_to_rafter: 'Purlin fixing',
  brace_end: 'Brace end connection',
};

/** Standards-based hole/slot pattern along a part's length. */
function holeSchedule(
  role: string,
  lengthMm: number,
  legSpanMm: number,
  moduleSpec: ModuleSpec,
  subArray: DesignSubArray,
  groups: BoltGroupDesign[] | undefined,
  clampDia: number,
): FabHole[] {
  const holes: FabHole[] = [];
  const modPitchMm = (subArray.orientation === 'landscape' ? moduleSpec.lengthMm : moduleSpec.widthMm) + 20;

  if (role === 'column') {
    const base = boltDia(groups, 'base_plate', 16);
    const top = boltDia(groups, 'rafter_to_column', 12);
    const e = endDistance(base.dia);
    // Base-plate anchor holes near the foot.
    for (let i = 0; i < Math.min(base.n, 2); i++) {
      holes.push({ atMm: e + i * (top.dia + 8), kind: 'hole', diaMm: base.dia + 2, slotLenMm: 0, note: 'Base plate anchor' });
    }
    // Rafter/beam connection holes near the head.
    for (let i = 0; i < Math.min(top.n, 2); i++) {
      holes.push({ atMm: lengthMm - endDistance(top.dia) - i * (top.dia + 8), kind: 'hole', diaMm: top.dia + 2, slotLenMm: 0, note: 'Rafter connection' });
    }
    return dedupe(holes, lengthMm);
  }

  if (role === 'rafter') {
    const rc = boltDia(groups, 'rafter_to_column', 12);
    const pr = boltDia(groups, 'purlin_to_rafter', 12);
    holes.push({ atMm: endDistance(rc.dia), kind: 'hole', diaMm: rc.dia + 2, slotLenMm: 0, note: 'Column connection' });
    holes.push({ atMm: lengthMm - endDistance(rc.dia), kind: 'hole', diaMm: rc.dia + 2, slotLenMm: 0, note: 'Column connection' });
    // Purlin fixing slots at ~3 evenly spaced stations (matches addPurlins count).
    const stations = 3;
    for (let i = 1; i <= stations; i++) {
      holes.push({ atMm: (lengthMm * i) / (stations + 1), kind: 'slot', diaMm: pr.dia + 2, slotLenMm: 20, note: 'Purlin fixing' });
    }
    return dedupe(holes, lengthMm);
  }

  if (role === 'purlin' || role === 'rail' || role === 'crossbeam') {
    const pr = boltDia(groups, 'purlin_to_rafter', 12);
    // Support fixing slots at each rafter/leg crossing.
    const supportSlotLen = 30;
    const nSupports = Math.max(2, Math.round(lengthMm / legSpanMm) + 1);
    for (let i = 0; i < nSupports; i++) {
      const at = i === 0 ? endDistance(pr.dia)
        : i === nSupports - 1 ? lengthMm - endDistance(pr.dia)
          : (lengthMm * i) / (nSupports - 1);
      holes.push({ atMm: at, kind: 'slot', diaMm: pr.dia + 2, slotLenMm: supportSlotLen, note: 'Support fixing' });
    }
    // Module clamp slots at each module boundary along the run.
    const nMods = Math.max(1, Math.floor(lengthMm / modPitchMm));
    for (let i = 1; i < nMods; i++) {
      holes.push({ atMm: i * modPitchMm, kind: 'slot', diaMm: clampDia + 2, slotLenMm: 20, note: 'Module clamp' });
    }
    return dedupe(holes, lengthMm);
  }

  // brace / torque_tube — bolted at both ends.
  const bg = boltDia(groups, role === 'brace' ? 'rafter_to_column' : 'purlin_to_rafter', 12);
  holes.push({ atMm: endDistance(bg.dia), kind: 'slot', diaMm: bg.dia + 2, slotLenMm: 30, note: 'End connection' });
  holes.push({ atMm: lengthMm - endDistance(bg.dia), kind: 'slot', diaMm: bg.dia + 2, slotLenMm: 30, note: 'End connection' });
  return dedupe(holes, lengthMm);
}

/** Drop holes that collapse onto the same station and clamp within the length. */
function dedupe(holes: FabHole[], lengthMm: number): FabHole[] {
  const out: FabHole[] = [];
  for (const h of holes) {
    const at = Math.min(lengthMm - 5, Math.max(5, Math.round(h.atMm)));
    if (out.some(o => Math.abs(o.atMm - at) < 6 && o.kind === h.kind)) continue;
    out.push({ ...h, atMm: at });
  }
  return out.sort((a, b) => a.atMm - b.atMm);
}

function partNotes(role: string): string[] {
  const common = [
    'All dimensions in mm unless otherwise specified.',
    'Fabrication tolerance IS 2102 (Medium Class).',
    'Hot-dip galvanize per IS 4759 after fabrication; no cutting/drilling post-galv.',
    'Remove all burrs; round off sharp edges.',
  ];
  if (role === 'purlin' || role === 'rail') {
    common.push('Do not drag hat purlins over one another when stacked — lift to move.');
  }
  return common;
}
