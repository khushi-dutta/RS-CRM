// =============================================================================
// IFC4 (Industry Foundation Classes) Export — BIM handoff
//
// Emits an ISO-10303-21 STEP file describing the mounting structure as a real
// BIM model: an IfcProject → IfcSite → IfcBuilding → IfcBuildingStorey spatial
// hierarchy containing IfcColumn / IfcMember / IfcFooting / IfcPlate elements,
// each with an extruded-solid body representation and an associated material.
// Opens in Revit, Tekla, ArchiCAD, Solibri, BlenderBIM, and any IFC viewer.
//
// Engine member coordinates are [East, Up, North] (Y-up); IFC is Z-up, so we
// remap (x, y, z) → (East, North, Up) = (x, z, y).
// =============================================================================

import type { StructuralAssembly, StructuralMember, StructuralMaterial } from '../store/types';

type Vec3 = [number, number, number];

interface IfcExportMeta {
  projectName?: string;
  siteName?: string;
  author?: string;
  organization?: string;
}

// ─── STEP entity manager ─────────────────────────────────────────────────────

class StepFile {
  private lines: string[] = [];
  private nextId = 1;

  /** Add an entity body (e.g. "IFCDIRECTION((0.,0.,1.))") and return its #ref. */
  add(body: string): string {
    const id = this.nextId++;
    this.lines.push(`#${id}=${body};`);
    return `#${id}`;
  }

  render(header: string): string {
    return `ISO-10303-21;\nHEADER;\n${header}\nENDSEC;\nDATA;\n${this.lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
  }
}

/** IFC-compressed 22-char GUID (random; valid for interchange). */
function ifcGuid(): string {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
  let s = '';
  for (let i = 0; i < 22; i++) s += chars[Math.floor(Math.random() * 64)];
  return s;
}

const f = (n: number): string => {
  // IFC reals must contain a decimal point.
  if (!isFinite(n)) return '0.';
  const r = Math.round(n * 1e6) / 1e6;
  return Number.isInteger(r) ? `${r}.` : `${r}`;
};

function toIfc(p: Vec3): Vec3 { return [p[0], p[2], p[1]]; } // East,Up,North → East,North,Up

function subv(a: Vec3, b: Vec3): Vec3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function lenv(a: Vec3): number { return Math.hypot(a[0], a[1], a[2]); }
function normv(a: Vec3): Vec3 { const l = lenv(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function crossv(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

const MATERIAL_LABEL: Record<StructuralMaterial, string> = {
  steel_galv: 'Galvanized Steel S275',
  aluminum: 'Aluminium 6063-T6',
  stainless: 'Stainless Steel 304',
  concrete: 'Concrete M25',
};

function ifcClassForMember(t: StructuralMember['type']): string {
  switch (t) {
    case 'column': return 'IFCCOLUMN';
    case 'rail': case 'rafter': case 'purlin': case 'crossbeam': case 'torque_tube': return 'IFCBEAM';
    case 'brace': return 'IFCMEMBER';
    default: return 'IFCMEMBER';
  }
}

/** Build the IFC4 STEP text for a structural assembly. */
export function exportStructureIfc(assembly: StructuralAssembly, meta: IfcExportMeta = {}): string {
  const step = new StepFile();

  // ── Owner / application boilerplate ────────────────────────────────────────
  const person = step.add(`IFCPERSON($,$,'${esc(meta.author || 'Engineer')}',$,$,$,$,$)`);
  const org = step.add(`IFCORGANIZATION($,'${esc(meta.organization || 'Solar Studio')}',$,$,$)`);
  const personOrg = step.add(`IFCPERSONANDORGANIZATION(${person},${org},$)`);
  const app = step.add(`IFCAPPLICATION(${org},'1.0','Solar Studio','SolarStudio')`);
  const nowTs = Math.floor(Date.now() / 1000);
  const owner = step.add(`IFCOWNERHISTORY(${personOrg},${app},$,.ADDED.,$,${personOrg},${app},${nowTs})`);

  // ── Units (SI metre) ───────────────────────────────────────────────────────
  const uLen = step.add(`IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)`);
  const uArea = step.add(`IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)`);
  const uVol = step.add(`IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)`);
  const uAng = step.add(`IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)`);
  const units = step.add(`IFCUNITASSIGNMENT((${uLen},${uArea},${uVol},${uAng}))`);

  // ── Geometric context ──────────────────────────────────────────────────────
  const originPt = step.add(`IFCCARTESIANPOINT((0.,0.,0.))`);
  const dirZ = step.add(`IFCDIRECTION((0.,0.,1.))`);
  const dirX = step.add(`IFCDIRECTION((1.,0.,0.))`);
  const worldAxes = step.add(`IFCAXIS2PLACEMENT3D(${originPt},${dirZ},${dirX})`);
  const ctx = step.add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${worldAxes},$)`);
  const bodyCtx = step.add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`);

  // ── Spatial hierarchy ──────────────────────────────────────────────────────
  const worldPlacement = step.add(`IFCLOCALPLACEMENT($,${worldAxes})`);
  const project = step.add(`IFCPROJECT('${ifcGuid()}',${owner},'${esc(meta.projectName || 'Solar PV Project')}',$,$,$,$,(${ctx}),${units})`);
  const site = step.add(`IFCSITE('${ifcGuid()}',${owner},'${esc(meta.siteName || 'Site')}',$,$,${worldPlacement},$,$,.ELEMENT.,$,$,$,$,$)`);
  const building = step.add(`IFCBUILDING('${ifcGuid()}',${owner},'Solar Array',$,$,${worldPlacement},$,$,.ELEMENT.,$,$,$)`);
  const storey = step.add(`IFCBUILDINGSTOREY('${ifcGuid()}',${owner},'Mounting Structure',$,$,${worldPlacement},$,$,.ELEMENT.,0.)`);

  step.add(`IFCRELAGGREGATES('${ifcGuid()}',${owner},$,$,${project},(${site}))`);
  step.add(`IFCRELAGGREGATES('${ifcGuid()}',${owner},$,$,${site},(${building}))`);
  step.add(`IFCRELAGGREGATES('${ifcGuid()}',${owner},$,$,${building},(${storey}))`);

  // ── Materials (deduplicated) ───────────────────────────────────────────────
  const materialRefs = new Map<StructuralMaterial, string>();
  const materialElements = new Map<StructuralMaterial, string[]>();
  const materialRef = (m: StructuralMaterial): string => {
    if (!materialRefs.has(m)) materialRefs.set(m, step.add(`IFCMATERIAL('${esc(MATERIAL_LABEL[m] || m)}',$,$)`));
    return materialRefs.get(m)!;
  };

  // ── Elements ───────────────────────────────────────────────────────────────
  const elementRefs: string[] = [];

  for (const m of assembly.members) {
    if (['clamp', 'l_foot', 'foundation'].includes(m.type)) continue;
    const ref = addMemberElement(step, m, owner, storey, worldPlacement, bodyCtx);
    if (!ref) continue;
    elementRefs.push(ref);
    if (!materialElements.has(m.material)) materialElements.set(m.material, []);
    materialElements.get(m.material)!.push(ref);
  }

  for (const found of assembly.foundations) {
    const ref = addFootingElement(step, found, owner, storey, worldPlacement, bodyCtx);
    elementRefs.push(ref);
    const mat: StructuralMaterial = 'concrete';
    if (!materialElements.has(mat)) materialElements.set(mat, []);
    materialElements.get(mat)!.push(ref);
  }

  // Contain all elements in the storey.
  if (elementRefs.length > 0) {
    step.add(`IFCRELCONTAINEDINSPATIALSTRUCTURE('${ifcGuid()}',${owner},$,$,(${elementRefs.join(',')}),${storey})`);
  }

  // Associate materials.
  for (const [mat, els] of materialElements) {
    step.add(`IFCRELASSOCIATESMATERIAL('${ifcGuid()}',${owner},$,$,(${els.join(',')}),${materialRef(mat)})`);
  }

  const header =
    `FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');\n` +
    `FILE_NAME('${esc(meta.projectName || 'solar-structure')}.ifc','${new Date().toISOString()}',('${esc(meta.author || 'Engineer')}'),('${esc(meta.organization || 'Solar Studio')}'),'Solar Studio','Solar Studio','');\n` +
    `FILE_SCHEMA(('IFC4'));`;

  return step.render(header);
}

/** Extruded-solid body for a prismatic member; returns the element #ref. */
function addMemberElement(
  step: StepFile, m: StructuralMember, owner: string, _storey: string, worldPlacement: string, bodyCtx: string,
): string | null {
  const start = toIfc(m.start);
  const end = toIfc(m.end);
  const axis = subv(end, start);
  const L = lenv(axis);
  if (L < 1e-4) return null;
  const az = normv(axis);
  // RefDirection perpendicular to the axis (X of the local frame).
  const upRef: Vec3 = Math.abs(az[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  const refX = normv(crossv(upRef, az));

  // Local placement: origin at member start, local Z = member axis.
  const locPt = step.add(`IFCCARTESIANPOINT((${f(start[0])},${f(start[1])},${f(start[2])}))`);
  const locZ = step.add(`IFCDIRECTION((${f(az[0])},${f(az[1])},${f(az[2])}))`);
  const locX = step.add(`IFCDIRECTION((${f(refX[0])},${f(refX[1])},${f(refX[2])}))`);
  const locAxes = step.add(`IFCAXIS2PLACEMENT3D(${locPt},${locZ},${locX})`);
  const placement = step.add(`IFCLOCALPLACEMENT(${worldPlacement},${locAxes})`);

  // Profile + extrusion (in the member's local frame: extrude along +Z).
  const solid = extrudedRect(step, Math.max(m.sectionW, 0.01), Math.max(m.sectionH, 0.01), L);
  const shapeRep = step.add(`IFCSHAPEREPRESENTATION(${bodyCtx},'Body','SweptSolid',(${solid}))`);
  const prodShape = step.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${shapeRep}))`);

  const cls = ifcClassForMember(m.type);
  const name = `${m.type.replace(/_/g, ' ')}`;
  // IfcColumn/IfcBeam/IfcMember(GlobalId,Owner,Name,Desc,ObjectType,Placement,Rep,Tag,PredefinedType)
  return step.add(`${cls}('${ifcGuid()}',${owner},'${esc(name)}',$,$,${placement},${prodShape},$,$)`);
}

/** Buried box footing; returns the element #ref. */
function addFootingElement(
  step: StepFile, found: StructuralAssembly['foundations'][number], owner: string, _storey: string, worldPlacement: string, bodyCtx: string,
): string {
  const topY = found.elevationM ?? 0;
  const depth = Math.max(found.depthM, 0.1);
  const w = Math.max(found.widthM, 0.05);
  // Place origin at the footing top centre; extrude downward (local Z = -up).
  const start: Vec3 = toIfc([found.positionX, topY, found.positionZ]);
  const locPt = step.add(`IFCCARTESIANPOINT((${f(start[0])},${f(start[1])},${f(start[2])}))`);
  const locZ = step.add(`IFCDIRECTION((0.,0.,-1.))`);
  const locX = step.add(`IFCDIRECTION((1.,0.,0.))`);
  const locAxes = step.add(`IFCAXIS2PLACEMENT3D(${locPt},${locZ},${locX})`);
  const placement = step.add(`IFCLOCALPLACEMENT(${worldPlacement},${locAxes})`);

  const solid = extrudedRect(step, w, w, depth);
  const shapeRep = step.add(`IFCSHAPEREPRESENTATION(${bodyCtx},'Body','SweptSolid',(${solid}))`);
  const prodShape = step.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${shapeRep}))`);
  return step.add(`IFCFOOTING('${ifcGuid()}',${owner},'${esc(found.type.replace(/_/g, ' '))}',$,$,${placement},${prodShape},$,.PAD_FOOTING.)`);
}

/** IfcExtrudedAreaSolid of a centred rectangle (w×h) extruded by depth. */
function extrudedRect(step: StepFile, w: number, h: number, depth: number): string {
  const p2 = step.add(`IFCCARTESIANPOINT((0.,0.))`);
  const d2 = step.add(`IFCDIRECTION((1.,0.))`);
  const pos2 = step.add(`IFCAXIS2PLACEMENT2D(${p2},${d2})`);
  const profile = step.add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${pos2},${f(w)},${f(h)})`);
  const p3 = step.add(`IFCCARTESIANPOINT((0.,0.,0.))`);
  const dz = step.add(`IFCDIRECTION((0.,0.,1.))`);
  const dx = step.add(`IFCDIRECTION((1.,0.,0.))`);
  const pos3 = step.add(`IFCAXIS2PLACEMENT3D(${p3},${dz},${dx})`);
  const extDir = step.add(`IFCDIRECTION((0.,0.,1.))`);
  return step.add(`IFCEXTRUDEDAREASOLID(${profile},${pos3},${extDir},${f(depth)})`);
}

function esc(s: string): string {
  // IFC strings are single-quoted; escape embedded quotes by doubling.
  return String(s).replace(/'/g, "''").replace(/[\r\n]+/g, ' ');
}
