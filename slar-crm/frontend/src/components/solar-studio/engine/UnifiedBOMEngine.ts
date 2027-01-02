// =============================================================================
// Unified Engineering Bill of Materials (BOM) Engine
// =============================================================================
// Synthesizes data across all solar design subsystems:
//   1. Primary Equipment (PV Modules & Inverters from databases)
//   2. 3D DC String Wiring (from physical string routing in WireRoutingEngine)
//   3. SLD-Driven Switchgear & Protection (MCBs, SPDs, Fuses, ACDB, DCDB from sld-calculator)
//   4. Earthing & Lightning Protection (Earth pits, strips, electrodes per IS 3043 / IS 2309)
//   5. Structural Mounting Structure (Rafters, purlins, columns, rails, fasteners, foundations)
//   6. Balance of System (Conduits, cable trays, ties, safety labels, LOTO, fire safety)
//
// Compliant with IS 732, IS 3043, IS 8130, IS 875, IEC 60228, CEA 2013 Regulations.
// =============================================================================

import type { BOMItem } from '../store/types';
import {
  MODULE_DATABASE,
  INVERTER_DATABASE,
  getEffectiveInverters,
  getBestInverterForSystem,
  getInverterUnitCount,
} from '../store/designStore';
import { calculateStringWireLength3D, calculateAcCableRoute3D } from './WireRoutingEngine';
import { generateStructure, resolveMountingConfig, generateBOM } from './MountingStructureEngine';
import { acBreakerType, calculateProtectionDevices, dcSystemVoltage, generateSLDConfiguration, sizeAcBreaker, sizeConductor, type AcBreaker } from '../../../utils/sld-calculator';
import { RESISTIVITY } from './WireSizeCalc';
import { calculateAuxPowerSizing } from './AuxPowerUpsEngine';
import { calculateShortCircuitFaultLevel } from './ThreePhaseElectrical';
import { checkSelectivity } from './ProtectionCoordination';
import { cableLabel, sizeMainCable, type MainCable } from './AcCableSizing';
import { calculateArcFlashHazard } from './ArcFlashEngine';
import { calculateRadialLoadFlow } from './LoadFlowEngine';
import { sizeBESS } from './BESSEngine';
import { calculateTrenchingAndConduit } from './CableRoutingEngine';
import { calculateEnclosureThermalSizing } from './ThermalEnclosureEngine';

/** The AC side as it stands in the parts list, for the wiring diagram. */
export interface AcPlan {
  inverterCount: number;
  /** From each inverter to its AC box */
  tail: { sizeMm2: number; runs: number; ratedCurrentA: number; lengthM: number; voltageDropPct: number };
  /** From the AC box, or the main breaker, to the grid */
  main: { cable: MainCable; lengthM: number };
  /** Missing with one inverter, whose AC box holds it */
  mainBreaker?: AcBreaker & { type: string };
  /** The breaker in the AC box, and the earth-leakage breaker, by inverter type */
  boxes: Record<string, AcBreaker & { type: string; rccb: string }>;
}

/** The DC side as it stands in the parts list, for the wiring diagram. */
export interface DcPlan {
  stringCable: { sizeMm2: number; lengthM: number; voltageDropPct: number };
  /** From the DC box to one inverter with this many strings. Missing when each string has an input
   *  of its own, because the string cables then carry on through the box to the inverter. */
  mainCableFor: (spec: any, strings: number, panelsPerString: number) => (ReturnType<typeof sizeConductor> & { lengthM: number }) | undefined;
  /** The protection of one inverter with this many strings. No main breaker means it does not need one. */
  devicesFor: (spec: any, strings: number) => { fuseA: number; isolatorA: number; mainBreaker?: { ratingA: number; type: string } };
}

/** From the DC box to its inverter, where the strings are joined in the box (m) */
const DC_MAIN_M = 15;
const joinsStrings = (spec: any, strings: number) => strings > (spec?.mpptCount || 2);

/** The checks made while the parts list is worked out. Each is missing when the design does not need it. */
export interface EngineeringStudy {
  lowVoltage?: {
    cable: MainCable;
    breaker: AcBreaker;
    runM: number;
    shortCircuit: ReturnType<typeof calculateShortCircuitFaultLevel>;
    selectivity: ReturnType<typeof checkSelectivity>;
    arcFlash: ReturnType<typeof calculateArcFlashHazard>;
    loadFlow: ReturnType<typeof calculateRadialLoadFlow>;
    maxLoadingPct: number;
    totalLossKw: number;
  };
  ac?: AcPlan;
  dc?: DcPlan;
  trench?: ReturnType<typeof calculateTrenchingAndConduit>;
  cooling?: ReturnType<typeof calculateEnclosureThermalSizing>;
  battery?: ReturnType<typeof sizeBESS>;
}

/** Taken from the parts list itself, so the two always agree. */
export function getEngineeringStudy(store: any): EngineeringStudy {
  const study: EngineeringStudy = {};
  generateUnifiedProjectBOM(store, study);
  return study;
}

function round(val: number, decimals: number = 1): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

/** Datasheet efficiencies are stored as fractions (0.984), some as percentages (98.4). */
const percent = (value: number | undefined, fallback: number) =>
  Number((!value ? fallback : value <= 1 ? value * 100 : value).toFixed(2));

/**
 * Generates a comprehensive, bankable engineering Bill of Materials for the entire project.
 * The engineering checks behind it are left in `study`.
 */
export function generateUnifiedProjectBOM(store: any, study: EngineeringStudy = {}): BOMItem[] {
  const items: BOMItem[] = [];

  // ─── 0. System Capacity & Basic Metrics ──────────────────────────────────────
  const totalModules = store.subArrays.reduce((s: number, sa: any) => s + (sa.modules?.length || 0), 0);
  
  let systemKw = 0;
  let primaryModuleSpec: any = null;
  const moduleCountsBySpec = new Map<string, { spec: any; count: number }>();

  for (const sa of store.subArrays) {
    const spec = MODULE_DATABASE.find((m: any) => m.id === sa.moduleSpecId);
    if (spec) {
      if (!primaryModuleSpec) primaryModuleSpec = spec;
      const count = sa.modules?.length || 0;
      systemKw += (count * spec.wattage) / 1000;
      
      const prev = moduleCountsBySpec.get(spec.id) || { spec, count: 0 };
      prev.count += count;
      moduleCountsBySpec.set(spec.id, prev);
    }
  }

  if (!primaryModuleSpec && MODULE_DATABASE.length > 0) {
    primaryModuleSpec = MODULE_DATABASE[0];
  }

  const projType = store.projectConfig?.type;
  let primaryInverterSpec: any = null;
  const inverterCountsBySpec = new Map<string, { spec: any; count: number; inverters: any[] }>();

  const effectiveInverters = getEffectiveInverters(store.inverters || [], store.subArrays || [], store.projectConfig);
  const effectiveInverterCount = Math.max(1, getInverterUnitCount(effectiveInverters));
  if (effectiveInverters && effectiveInverters.length > 0) {
    for (const inv of effectiveInverters) {
      const spec = INVERTER_DATABASE.find((s: any) => s.id === inv.inverterSpecId) ||
                   INVERTER_DATABASE.find((i: any) => i.id === store.projectConfig?.defaultInverterId) ||
                   getBestInverterForSystem(systemKw, projType) ||
                   INVERTER_DATABASE[0];
      if (!primaryInverterSpec) primaryInverterSpec = spec;
      const qty = inv.quantity || 1;
      const prev = inverterCountsBySpec.get(spec.id) || { spec, count: 0, inverters: [] };
      prev.count += qty;
      prev.inverters.push(inv);
      inverterCountsBySpec.set(spec.id, prev);
    }
  } else if (systemKw > 0) {
    primaryInverterSpec =
      INVERTER_DATABASE.find((i: any) => i.id === store.projectConfig?.defaultInverterId) ||
      getBestInverterForSystem(systemKw, projType) ||
      INVERTER_DATABASE[0];
    const estCount = Math.max(1, Math.ceil(systemKw / (primaryInverterSpec?.capacityKw || 10)));
    inverterCountsBySpec.set(primaryInverterSpec.id, { spec: primaryInverterSpec, count: estCount, inverters: [] });
  }

  // ─── 1. Primary Equipment — PV Modules ───────────────────────────────────────
  for (const { spec, count } of moduleCountsBySpec.values()) {
    if (count <= 0) continue;
    const unitWt = spec.weightKg || 22;
    const totalWt = round(count * unitWt);
    const kwp = round((count * spec.wattage) / 1000, 2);
    items.push({
      category: 'Primary Equipment - Modules',
      description: `${spec.brand || 'Solar'} ${spec.model || 'PV Module'} - ${spec.wattage}Wp (${spec.technology || 'Mono PERC Bifacial/Monofacial'})`,
      make: spec.brand || 'Tier-1 Standard',
      unit: 'Nos',
      quantity: count,
      unitWeightKg: unitWt,
      totalWeightKg: totalWt,
      notes: `Total Sub-capacity: ${kwp} kWp | Voc: ${spec.voc || 49.5}V, Isc: ${spec.isc || 13.85}A, Efficiency: ${percent(spec.efficiency, 21.5)}%`
    });
  }

  // ─── 2. Primary Equipment — Inverters ────────────────────────────────────────
  for (const { spec, count } of inverterCountsBySpec.values()) {
    if (count <= 0) continue;
    const unitWt = spec.weightKg || 25;
    const totalWt = round(count * unitWt);
    const phaseStr = spec.phase === '3-Phase' || spec.phase === 'TRIPLE' || /3|three/i.test(String(spec.phase)) ? 'Three-Phase' : 'Single-Phase';
    items.push({
      category: 'Primary Equipment - Inverters',
      description: `${spec.brand || 'Solar'} ${spec.model || 'Grid-Tie Inverter'} - ${spec.capacityKw} kW (${phaseStr}, ${spec.mpptCount || 2} MPPT)`,
      make: spec.brand || 'Tier-1 Standard',
      unit: 'Nos',
      quantity: count,
      unitWeightKg: unitWt,
      totalWeightKg: totalWt,
      notes: `Max DC Input: ${spec.maxInputVoltage || 1000}V | Max Efficiency: ${percent(spec.efficiency, 98.5)}% | IP65 Enclosure`
    });
  }

  // ─── 3. BOS — DC Wiring & Connectors ─────────────────────────────────────────
  let totalDcWireMeters = 0;
  let totalStrings = 0;
  let stringCable: DcPlan['stringCable'] | undefined;

  if (effectiveInverters && effectiveInverters.length > 0) {
    for (const inv of effectiveInverters) {
      if (inv.strings && inv.strings.length > 0) {
        // The main DC cable covers the last stretch of joined strings
        const spec = INVERTER_DATABASE.find(i => i.id === inv.inverterSpecId);
        const boxToInverterM = joinsStrings(spec, Math.ceil(inv.strings.length / (inv.quantity || 1))) ? DC_MAIN_M : 0;
        for (const str of inv.strings) {
          totalStrings++;
          const len = calculateStringWireLength3D(store, inv, str, boxToInverterM);
          totalDcWireMeters += len > 0 ? len : 25;
        }
      } else {
        const estStrings = Math.max(1, Math.round((inv.quantity || 1) * (primaryInverterSpec?.capacityKw || 5) / 3.5));
        totalStrings += estStrings;
        totalDcWireMeters += estStrings * 30;
      }
    }
  } else if (systemKw > 0) {
    totalStrings = Math.max(1, Math.round(systemKw / 3.5));
    totalDcWireMeters = totalStrings * 30;
  }

  if (totalDcWireMeters > 0) {
    const dcCableQty = round(totalDcWireMeters * 1.1); // 10% installation contingency

    // Size the DC string cable properly: 1.5% voltage-drop limit at Impp over
    // a 30m typical string run, ampacity check at 1.25×Isc. This replaces the
    // previous binary 4/6 mm² heuristic that never actually verified the drop.
    const impp  = primaryModuleSpec?.impp  || 13;
    const isc   = primaryModuleSpec?.isc   || 13.85;
    const vmpp  = (primaryModuleSpec?.vmpp || 41.5) * 14; // 14 panels per string est.
    const rho   = 0.0172;  // Cu resistivity (Ω·mm²/m)
    const runM  = 30;      // representative single string run length
    const allowDropV = 0.015 * vmpp;
    const minAreaForDrop = allowDropV > 0 ? (2 * rho * runM * impp) / allowDropV : 0;
    const designI = isc * 1.25;
    // Standard sizes: pick smallest that satisfies both V-drop and ampacity
    // (ampacity table: 4mm²→31A, 6mm²→40A, 10mm²→54A for copper)
    const AMPACITY: Record<number, number> = { 4: 31, 6: 40, 10: 54, 16: 73, 25: 89 };
    let wireSize = 25;
    for (const s of [4, 6, 10, 16, 25]) {
      if (s >= minAreaForDrop && (AMPACITY[s] ?? 0) >= designI) { wireSize = s; break; }
    }
    const actualDropV = (2 * rho * runM * impp) / wireSize;
    const actualDropPct = vmpp > 0 ? round((actualDropV / vmpp) * 100, 2) : 0;
    stringCable = { sizeMm2: wireSize, lengthM: runM, voltageDropPct: actualDropPct };
    const unitWt = wireSize >= 10 ? 0.10 : wireSize >= 6 ? 0.075 : 0.055;
    items.push({
      category: 'BOS - DC Wiring & Connectors',
      description: `DC Solar Cable ${wireSize} mm² Cu/XLPE (UV Resistant, Dual Insulated, Red & Black, TUV/EN 50618)`,
      make: 'Polycab / Siechem / Apar / KEI',
      unit: 'mtr',
      quantity: dcCableQty,
      unitWeightKg: unitWt,
      totalWeightKg: round(dcCableQty * unitWt),
      notes: `Sized for Impp=${impp}A with ${actualDropPct}% voltage drop (<1.5% target). Includes 3D routing length + 20% bend slack + 10% installation allowance.`
    });
  }

  if (totalStrings > 0) {
    const mc4Pairs = round(totalStrings * 2 + Math.ceil(totalModules / 15));
    items.push({
      category: 'BOS - DC Wiring & Connectors',
      description: 'MC4 Connectors (1000V/1500V DC, IP68 Rated Male & Female Pair with Snap-In Lock)',
      make: 'Stäubli / Elmex / Amphenol',
      unit: 'Pairs',
      quantity: mc4Pairs,
      unitWeightKg: 0.02,
      totalWeightKg: round(mc4Pairs * 0.02),
      notes: 'String home-run terminations at modules/inverter and inter-table jumper connectors per IEC 62852.'
    });
  }

  // ─── 4. SLD-Driven Switchgear & Protection ───────────────────────────────────
  if (systemKw > 0) {
    const panelSpecs: any = {
      wattage: primaryModuleSpec?.wattage || 540,
      voc: primaryModuleSpec?.voc || 49.5,
      vmpp: primaryModuleSpec?.vmpp || 41.5,
      isc: primaryModuleSpec?.isc || 13.85,
      impp: primaryModuleSpec?.impp || 13.01,
      tempCoeffVoc: primaryModuleSpec?.tempCoeffVoc || -0.0028,
      maxSeriesFuse: primaryModuleSpec?.maxSeriesFuse,
    };
    const electricalSpecs = (spec: any): any => ({
      capacityKw: spec?.capacityKw || systemKw,
      maxInputVoltage: spec?.maxInputVoltage || 1000,
      mpptCount: spec?.mpptCount || 2,
      phase: /three|triple|3/i.test(String(spec?.phase ?? '')) ? 'Three' : 'Single'
    });
    const invSpecs = electricalSpecs(primaryInverterSpec);
    
    const sldConfig = generateSLDConfiguration(systemKw, totalModules, panelSpecs, invSpecs);
    const invCount = effectiveInverterCount;

    const hasGroundMount = store.subArrays.some((sa: any) =>
      sa.templateType === 'ground_mount'
      || ['fixed_tilt_single', 'fixed_tilt_double', 'sat_single_axis'].includes(sa.mountingConfig?.structureType));

    // The main cable carries what all the inverters can put out together, from the
    // AC box beside them to the grid. Its length is that of the farthest inverter's route.
    const acRoute = calculateAcCableRoute3D(store);
    const isThree = invSpecs.phase === 'Three';
    const vll = isThree ? 400 : 230;
    const pf = 0.95;
    const inverterKw = [...inverterCountsBySpec.values()].reduce((sum, { spec, count }) => sum + spec.capacityKw * count, 0) || systemKw;
    const mainCurrentA = (inverterKw * 1000) / (isThree ? Math.sqrt(3) * vll * pf : vll * pf);
    const mainRunM = acRoute.totalM > 0 ? Math.max(...acRoute.perInverterM) : 35;
    const mainCable = sizeMainCable({
      currentA: mainCurrentA, lengthM: mainRunM, voltageV: vll, isThreePhase: isThree, powerFactor: pf, maxDropPct: 2,
      laying: hasGroundMount ? 'bundled' : 'tray',
    });
    const tailCable = sldConfig.acCables[0];

    // One inverter's box holds the main breaker. Several have a box each, and a main breaker after them.
    const mainBreaker = sizeAcBreaker(mainCurrentA, mainCable.ratedCurrentA);
    const tripNote = ({ ratingA, tripA }: AcBreaker) => (tripA < ratingA ? ` Set its overload trip to ${tripA} A to protect the cable.` : '');

    const protectionOf = (spec: any, strings: number) => {
      const specs = electricalSpecs(spec);
      return calculateProtectionDevices({
        ...sldConfig.stringConfig, stringsInParallel: strings, dcCombinerRequired: joinsStrings(specs, strings),
      }, specs, panelSpecs);
    };
    const mainDcCableFor: DcPlan['mainCableFor'] = (spec, strings, panelsPerString) => joinsStrings(spec, strings)
      ? {
        ...sizeConductor(panelSpecs.impp * strings, panelSpecs.isc * strings * 1.25, DC_MAIN_M, panelSpecs.vmpp * panelsPerString, 1, 2),
        lengthM: DC_MAIN_M,
      }
      : undefined;
    if (stringCable) {
      study.dc = {
        stringCable,
        mainCableFor: mainDcCableFor,
        devicesFor: (spec, strings) => {
          const devices = protectionOf(spec, strings);
          const find = (location: string) => devices.find(dev => dev.location.startsWith(location));
          const amps = (location: string) => parseInt(find(location)?.rating ?? '', 10) || 0; // ratings start with "250A"
          const main = find('DC Main Circuit Breaker');
          return {
            fuseA: amps('DC String Fuse'), isolatorA: amps('DC Isolator'),
            mainBreaker: main && { ratingA: amps('DC Main Circuit Breaker'), type: main.type },
          };
        },
      };
    }

    const TAIL_M = 3;
    const acPlan: AcPlan = {
      inverterCount: invCount,
      tail: {
        sizeMm2: tailCable.sizeMm2, runs: tailCable.runs, ratedCurrentA: tailCable.ratedCurrentA, lengthM: TAIL_M,
        voltageDropPct: round((tailCable.voltageDrop * TAIL_M) / (tailCable.length || TAIL_M), 2),
      },
      main: { cable: mainCable, lengthM: mainRunM },
      // A combined breaker is never one of the small kind
      mainBreaker: invCount > 1 ? { ...mainBreaker, type: mainBreaker.ratingA > 1600 ? 'ACB' : 'MCCB' } : undefined,
      boxes: {},
    };
    study.ac = acPlan;

    // Every inverter has a DC box and an AC box, with devices sized for the strings on it.
    // What is inside a box is named in its line and not listed again. The same box or
    // device on several inverters makes one line.
    const perInverter = new Map<string, BOMItem>();
    const addPerInverter = (description: string, make: string, unitWt: number, quantity: number, notes: string) => {
      const total = quantity + (perInverter.get(description)?.quantity ?? 0);
      perInverter.set(description, {
        category: 'BOS - Protection & Switchgear', description, make, unit: 'Nos',
        quantity: total, unitWeightKg: unitWt, totalWeightKg: round(total * unitWt), notes,
      });
    };
    const mainDcCables = new Map<string, BOMItem>(); // inverters with the same cable make one line
    for (const { spec, inverters } of inverterCountsBySpec.values()) {
      const specs = electricalSpecs(spec);
      const isSpecThree = specs.phase === 'Three';
      const inverterA = (specs.capacityKw * 1000) / (isSpecThree ? Math.sqrt(3) * 400 * pf : 230 * pf);
      const breaker = invCount > 1 ? sizeAcBreaker(inverterA, tailCable.ratedCurrentA) : mainBreaker;
      const breakerType = acBreakerType(breaker.ratingA);

      for (const inv of inverters) {
        const units = inv.quantity || 1;
        const strings = inv.strings?.length || Math.max(1, Math.round((units * specs.capacityKw) / 3.5));
        const stringsPerUnit = Math.ceil(strings / units);
        const wiredPanels = (inv.strings ?? []).reduce((sum: number, str: any) => sum + str.moduleIds.length, 0);
        const mainDc = mainDcCableFor(spec, stringsPerUnit, wiredPanels / strings || 14);
        if (mainDc) {
          const description = `DC Main Cable ${cableLabel(mainDc.runs, mainDc.sizeMm2)} (1-Core Copper, ${dcSystemVoltage(specs.maxInputVoltage)}V DC, Red & Black) — DC box to inverter`;
          const metres = units * mainDc.runs * 2 * DC_MAIN_M + (mainDcCables.get(description)?.quantity ?? 0);
          const unitWt = round((8.96 * mainDc.sizeMm2 * 1.25) / 1000, 2);
          mainDcCables.set(description, {
            category: 'BOS - DC Wiring & Connectors', description, make: 'Polycab / Siechem / Apar / KEI', unit: 'mtr',
            quantity: metres, unitWeightKg: unitWt, totalWeightKg: round(metres * unitWt),
            notes: `Carries the joined strings of one inverter, up to ${round(mainDc.ratedCurrentA)} A. Allows ${DC_MAIN_M} m from each box to its inverter, `
              + `positive and negative${mainDc.runs > 1 ? `, with ${mainDc.runs} cables side by side for each` : ''}. Sized for under 1% voltage drop. Check the distance on site.`,
          });
        }
        const devices = protectionOf(spec, stringsPerUnit);
        const ratingOf = (location: string) => devices.find(dev => dev.location.startsWith(location))?.rating;
        acPlan.boxes[spec.id] = { ...breaker, type: breakerType, rccb: ratingOf('RCCB') ?? '' };
        const inBoxes = ['DC String Fuse', 'DC Isolator', 'DC Surge', 'AC Circuit Breaker', 'AC Surge'];

        const ways = Math.ceil(stringsPerUnit / 2) * 2; // boxes come with an even number
        addPerInverter(
          `DC Combiner Box (DCDB) ${ways} IN ${ways} OUT with IP65 Polycarbonate Enclosure, ${stringsPerUnit} DC String Fuses (${ratingOf('DC String Fuse')}), `
            + `DC Isolator (${ratingOf('DC Isolator')}) & SPD (${ratingOf('DC Surge')})`,
          'Elmex / Hensel / Havells', 3.5, units,
          'Compliant with IEC 61439-2 / IS 16242. Fuses, isolator and surge protection come inside the box.',
        );
        addPerInverter(
          `AC Distribution Box (ACDB) ${breaker.ratingA}A (${specs.phase}-Phase) with IP65 Enclosure, `
            + `AC Circuit Breaker (${breakerType} ${breaker.ratingA}A, ${isSpecThree ? '4-pole' : '2-pole'}), SPD (${ratingOf('AC Surge')}) & Indication Lamps`,
          'Havells / Schneider / ABB / Siemens', 5, units,
          `Compliant with IS 732 / IEC 60947. Breaker and surge protection come inside the box.${tripNote(breaker)}`,
        );
        for (const dev of devices.filter(d => !inBoxes.some(name => d.location.startsWith(name)))) {
          addPerInverter(
            `${dev.type} Switchgear — ${dev.location} (${dev.rating})`, 'Havells / Schneider / ABB / L&T',
            dev.type === 'MCCB' ? 1.5 : 0.3, dev.quantity * units, `Standard compliance: ${dev.standard || 'IS / IEC'}`,
          );
        }
      }
    }
    items.push(...mainDcCables.values(), ...perInverter.values());

    if (acPlan.mainBreaker) {
      const { ratingA, isEnough, type } = acPlan.mainBreaker;
      items.push({
        category: 'BOS - Protection & Switchgear',
        description: `Main AC Breaker ${ratingA}A ${type} (${isThree ? '4-pole' : '2-pole'}, ${vll}V, 36 kA) — combines all inverters before the grid`,
        make: 'Havells / Schneider / ABB / L&T',
        unit: 'Nos',
        quantity: 1,
        notes: `IEC 60947-2. All ${invCount} inverters give ${round(mainCurrentA)} A, and the breaker is sized for 1.25 times that.${tripNote(mainBreaker)}`
          + (isEnough ? '' : ' Too small: no single low-voltage breaker carries this much. Plan a transformer.'),
      });
    }

    // ─── 5. BOS — AC Wiring ────────────────────────────────────────────────────
    {
      const cores = isThree ? 4 : 3;
      const armour = systemKw > 10 ? ', Armoured XLPE' : '';
      const addCable = (label: string, sizeMm2: number, location: string, metres: number, notes: string) => {
        // Copper, and about a quarter more for the insulation and sheath
        const unitWt = round((8.96 * sizeMm2 * cores * 1.25) / 1000, 2);
        items.push({
          category: 'BOS - AC Wiring',
          description: `AC Power Cable ${label} (${cores}-Core Copper, 1100V${armour}) — ${location}`,
          make: 'Polycab / Havells / Finolex / KEI',
          unit: 'mtr',
          quantity: round(metres),
          unitWeightKg: unitWt,
          totalWeightKg: round(metres * unitWt),
          notes,
        });
      };
      addCable(tailCable.cableSize, tailCable.sizeMm2, tailCable.location, invCount * TAIL_M * tailCable.runs,
        `Carries ${round(tailCable.ratedCurrentA)} A per inverter. ACDB adjacent to inverter (${TAIL_M}m tail each).`);

      const { runs, sizeMm2, ratedCurrentA, voltageDrop } = mainCable;
      addCable(cableLabel(runs, sizeMm2), sizeMm2, 'AC Cable (ACDB to Grid)', mainRunM * runs,
        `${runs > 1 ? `${runs} cables side by side, ${round(mainRunM)} m each, ${hasGroundMount ? 'bundled' : 'in a single layer on a tray'}. ` : ''}`
        + `Carries ${round(ratedCurrentA)} A for ${round(mainCurrentA)} A. Voltage drop ${voltageDrop.voltageDropPct}% (limit 2%). `
        + `${acRoute.totalM > 0 ? acRoute.note : 'Estimated (no inverter positions placed yet)'}.`);
    }

    // ─── 5B. Electrical Analysis — SC study, coordination, arc-flash, load-flow ─
    // Runs a short-circuit study at the ACDB, a 3-phase voltage-drop check on
    // the measured AC run, MCB↔MCCB selectivity, a radial load-flow, and an
    // IEEE-1584-style arc-flash hazard — turning the switchgear BOM lines into
    // engineering-verified selections.
    {
      const cableROhms = (mainCable.resistanceOhmsPerKm * mainRunM) / 1000;
      const cableXOhms = (0.08 * mainRunM) / 1000 / mainCable.runs;
      const sc = calculateShortCircuitFaultLevel({
        voltageLineToLineV: vll, sourceMva: 1.0, transformerImpedancePct: 5,
        cableResistanceOhms: cableROhms, cableReactanceOhms: cableXOhms,
        switchgearIcuKa: 36,
      });

      const invCurrentA = mainCurrentA / Math.max(invCount, 1);
      const sel = checkSelectivity({
        downstreamDevice: {
          id: 'inv-mcb', name: 'Inverter MCB', type: 'mccb-thermal-mag',
          nominalCurrentA: Math.max(16, Math.ceil(invCurrentA * 1.25)),
          magneticPickupIm: 8, breakingCapacityKa: 10,
        },
        upstreamDevice: {
          id: 'main-mccb', name: 'Main MCCB', type: 'mccb-thermal-mag',
          nominalCurrentA: mainBreaker.ratingA, thermalPickupIr: mainBreaker.tripA / mainBreaker.ratingA, magneticPickupIm: 8, breakingCapacityKa: 36,
        },
        maxFaultCurrentA: sc.shortCircuitCurrentIscKa * 1000,
      });

      const arc = calculateArcFlashHazard({
        equipmentId: 'ACDB / Main LV Board', systemVoltageV: vll,
        boltedFaultCurrentKa: sc.shortCircuitCurrentIscKa, clearingTimeSec: 0.08,
      });

      // Radial load-flow: grid (slack) → ACDB → inverter tails.
      const kwPerInv = inverterKw / Math.max(invCount, 1);
      const lf = calculateRadialLoadFlow({
        buses: [
          { id: 'grid', name: 'Grid POC', type: 'slack', nominalVoltageV: vll },
          { id: 'acdb', name: 'ACDB', type: 'pq', nominalVoltageV: vll, activePowerKw: 0 },
          ...Array.from({ length: Math.max(invCount, 1) }, (_, i) => ({
            id: `inv${i}`, name: `Inverter ${i + 1}`, type: 'inverter-source' as const,
            nominalVoltageV: vll, activePowerKw: kwPerInv,
          })),
        ],
        branches: [
          { id: 'main', fromBusId: 'grid', toBusId: 'acdb', resistanceOhms: cableROhms, reactanceOhms: cableXOhms, ratedCurrentA: mainCable.ratedCurrentA },
          ...Array.from({ length: Math.max(invCount, 1) }, (_, i) => ({
            id: `tail${i}`, fromBusId: 'acdb', toBusId: `inv${i}`,
            resistanceOhms: (RESISTIVITY.copper * TAIL_M) / (tailCable.sizeMm2 * tailCable.runs), ratedCurrentA: tailCable.ratedCurrentA,
          })),
        ],
        slackBusId: 'grid',
      });
      const maxLoading = lf.isConverged ? Math.max(...lf.branchResults.map(b => b.loadingPct)) : 0;
      const totalLossKw = lf.isConverged ? lf.branchResults.reduce((s, b) => s + b.activeLossKw, 0) : 0;
      study.lowVoltage = {
        cable: mainCable, breaker: mainBreaker, runM: mainRunM, shortCircuit: sc, selectivity: sel, arcFlash: arc, loadFlow: lf,
        maxLoadingPct: maxLoading, totalLossKw,
      };

      items.push({
        category: 'BOS - Protection & Switchgear',
        description: `Arc-Flash Warning Labels — ${arc.ppeCategory} (${arc.incidentEnergyCalPerCm2} cal/cm² @ ${arc.workingDistanceMm}mm)`,
        make: 'Standard ANSI Z535 / IS 2551 Acrylic',
        unit: 'Nos',
        quantity: invCount + 2,
        unitWeightKg: 0.1,
        totalWeightKg: round((invCount + 2) * 0.1),
        notes: `${arc.warningLabelText.replace(/\n/g, ' ')} Boundary ${arc.arcFlashBoundaryMeters} m. ${arc.requiredPPEDescription}`,
      });

      items.push({
        category: 'BOS - Protection & Switchgear',
        description: 'LV Electrical Study — Short-Circuit, Coordination, Load-Flow (engineering verification)',
        make: '—',
        unit: 'Lot',
        quantity: 1,
        notes: `Isc @ ACDB ${sc.shortCircuitCurrentIscKa} kA (Icu 36 kA ${sc.isSwitchgearCompliant ? 'OK' : 'EXCEEDED'}, margin ${sc.safetyMarginPct}%). `
          + `Main run ${cableLabel(mainCable.runs, mainCable.sizeMm2)} Cu: ΔV ${mainCable.voltageDrop.voltageDropPct}% (${mainCable.voltageDrop.isCompliant ? '≤2% OK' : 'OVER LIMIT'}, max ${mainCable.voltageDrop.maxLengthM} m). `
          + `Selectivity MCB↔MCCB: ${sel.coordinationStatus} `
          + `Load-flow: ${lf.isConverged ? `max branch loading ${round(maxLoading)}%, AC losses ${round(totalLossKw * 100) / 100} kW` : 'did not converge'}.`,
      });
    }

    // ─── 5C. Underground Cable Trenching (ground mounts) ────────────────────────
    // Ground-mount AC/DC runs go underground: size the conduit for the actual
    // conductor bundle (NEC 40% fill), and quantify excavation, sand bedding
    // and warning tape from the measured route length.
    if (hasGroundMount) {
      const trenchLen = Math.max(15, acRoute.totalM > 0 ? acRoute.totalM : 35);
      // Single cores by size (mm): a heavy cable no longer fits where a light one did
      const coreMm = mainCable.sizeMm2 >= 95 ? 19 : mainCable.sizeMm2 >= 70 ? 17 : mainCable.sizeMm2 >= 50 ? 15 : 14;
      const fillConduits = (conduits: number) => calculateTrenchingAndConduit({
        trenchLengthM: trenchLen,
        conductors: [
          { name: 'AC phase Cu/XLPE', quantity: (isThree ? 4 : 2) * Math.ceil(mainCable.runs / conduits), outerDiameterMm: coreMm },
          { name: 'Earth continuity', quantity: 1, outerDiameterMm: 9 },
        ],
      });
      let conduits = 1;
      while (conduits < mainCable.runs && !fillConduits(conduits).isConduitFillCompliant) conduits++;
      const trench = fillConduits(conduits);
      for (const t of trench.bom) if (t.category === 'Underground Conduit') t.quantity *= conduits;
      study.trench = trench;
      for (const t of trench.bom) {
        items.push({
          category: 'BOS - Civil & Trenching',
          description: t.description,
          make: 'On-site Civil / Standard HDPE',
          unit: t.unit,
          quantity: t.quantity,
          notes: `${conduits > 1 ? `${conduits} conduits` : 'Conduit'} ${trench.selectedConduitTradeSize}, fill ${trench.actualConduitFillPct}% (${trench.isConduitFillCompliant ? 'NEC OK' : 'OVER-FILL'}). Trench ${trenchLen} m.`,
        });
      }
    }

    // ─── 5D. Inverter Enclosure Thermal Management ──────────────────────────────
    // Sizes ventilation / HVAC for the inverter room from the actual heat
    // rejection (losses at rated efficiency) plus solar gain on the shell.
    if (invCount > 0 && systemKw >= 5) {
      const thermal = calculateEnclosureThermalSizing({
        enclosure: {
          widthM: Math.max(1.2, 0.8 * invCount),
          depthM: 0.6,
          heightM: 1.4,
        },
        heatSources: [{
          id: 'inverters', name: 'Grid-tie inverters',
          powerRatingKw: systemKw,
          efficiency: (primaryInverterSpec?.efficiency || 98) > 1
            ? (primaryInverterSpec?.efficiency || 98) / 100
            : (primaryInverterSpec?.efficiency || 0.98),
        }],
      });
      study.cooling = thermal;
      if (thermal.recommendedCoolingMethod !== 'natural-convection') {
        const isHvac = thermal.recommendedCoolingMethod === 'active-hvac-refrigeration';
        items.push({
          category: 'BOS - Protection & Switchgear',
          description: isHvac
            ? `Enclosure HVAC Unit — ${Math.max(0.5, Math.round(thermal.recommendedHvacCapacityKw * 10) / 10)} kW cooling`
            : `Forced Ventilation Kit — ${Math.ceil(thermal.requiredAirflowM3PerHour)} m³/h axial fans with dust filters`,
          make: isHvac ? 'Blue Star / Voltas Industrial' : 'Rittal / Standard Axial',
          unit: 'Set',
          quantity: 1,
          unitWeightKg: isHvac ? 35 : 6,
          totalWeightKg: isHvac ? 35 : 6,
          notes: thermal.summaryReport,
        });
      }
    }

    // ─── 5E. Battery Energy Storage (BESS) ──────────────────────────────────────
    if (store.bessConfig?.enabled && store.bessConfig.targetPowerKw > 0) {
      const bess = sizeBESS({
        application: store.bessConfig.application,
        targetPowerKw: store.bessConfig.targetPowerKw,
        targetDurationHours: store.bessConfig.targetDurationHours,
      });
      study.battery = bess;
      for (const b of bess.bom) {
        items.push({
          category: 'BESS - Energy Storage',
          description: b.description,
          make: b.unitSpec,
          unit: b.unit,
          quantity: b.quantity,
          notes: `Sized: ${bess.nominalInstalledEnergyKwh} kWh nominal / ${bess.requiredUsableEnergyKwh} kWh usable, PCS ${bess.pcsPowerRatingKw} kW, RTE ${bess.roundTripEfficiencyPct}%, ~${bess.estimatedCycleLife} cycles.`,
        });
      }
    }

    // ─── 6. Earthing & Lightning Protection ────────────────────────────────────
    const earthSpec = sldConfig.earthingSystem || { earthPitCount: systemKw > 10 ? 3 : 2, earthingResistance: '< 5Ω', earthingConductor: '25x3 mm GI Strip' };
    const pitCount = Math.max(earthSpec.earthPitCount || 2, systemKw > 15 ? 3 : 2);

    items.push({
      category: 'Earthing & Lightning Protection',
      description: 'Maintenance-Free Chemical Earthing Pit Kit (with Heavy Duty Inspection Chamber & Earth Enhancement Compound)',
      make: 'Jamna / Erico / Standard',
      unit: 'Set',
      quantity: pitCount,
      unitWeightKg: 25.0,
      totalWeightKg: round(pitCount * 25.0),
      notes: `Target earthing resistance: ${earthSpec.earthingResistance || '< 5Ω'} per IS 3043. Separate pits for DC structure, AC neutral, and LA.`
    });

    items.push({
      category: 'Earthing & Lightning Protection',
      description: 'Copper Bonded Steel Earth Rod (3000 mm length, 17.2 mm dia, 250 µm copper molecular bonding)',
      make: 'Jamna / Standard / Erico',
      unit: 'Nos',
      quantity: pitCount,
      unitWeightKg: 5.5,
      totalWeightKg: round(pitCount * 5.5),
      notes: 'IS 3043 compliant high-conductivity corrosion resistant earth electrode.'
    });

    const stripLen = round((invCount * 15) + (store.subArrays.length * 25) + 40);
    const stripDesc = systemKw > 10 ? 'Hot Dip Galvanized GI Earthing Strip (25x3 mm / 25x6 mm per IS 2629)' : 'Copper / GI Earthing Conductor (10 mm² / 16 mm² Green PVC Insulated per IS 732)';
    const stripWt = systemKw > 10 ? 0.58 : 0.15;
    items.push({
      category: 'Earthing & Lightning Protection',
      description: stripDesc,
      make: 'Standard GI / Polycab Cu',
      unit: 'mtr',
      quantity: stripLen,
      unitWeightKg: stripWt,
      totalWeightKg: round(stripLen * stripWt),
      notes: 'Provides continuous earth grid bonding module frames, mounting tables, inverter enclosure, and switchgear to earth pits per IS 3043.'
    });

    const laCount = Math.max(1, Math.ceil(systemKw / 50));
    items.push({
      category: 'Earthing & Lightning Protection',
      description: 'Lightning Arrestor (Conventional 5-Spike / ESE Type with 3m GI Mast, Insulated Base & Guy Wires)',
      make: 'LPI / Jamna / Erico',
      unit: 'Set',
      quantity: laCount,
      unitWeightKg: 12.0,
      totalWeightKg: round(laCount * 12.0),
      notes: 'Provides 45° conical / ESE dome protection zone across solar rooftop array per IS 2309.'
    });

    const thimbleCount = round(pitCount * 6 + invCount * 8 + 12);
    items.push({
      category: 'Earthing & Lightning Protection',
      description: 'Heavy Duty Copper / Bi-metallic Lugs & Thimbles (Ring, Pin & Tubular types, assorted sizes 4 mm² to 35 mm²)',
      make: 'Dowells / Jainson / 3M',
      unit: 'Set',
      quantity: thimbleCount,
      unitWeightKg: 0.05,
      totalWeightKg: round(thimbleCount * 0.05),
      notes: 'For low-resistance crimped terminations at earth electrodes, DCDB, ACDB, and inverters per IS 8309.'
    });
  }

  // ─── 7. Mounting Structure (Aggregated from Subarrays) ───────────────────────
  const structMap = new Map<string, BOMItem>();
  // A carport/bike-shelter canopy belongs to the roof, not to each subarray —
  // when several subarrays share one such roof, only compute its columns/
  // rafters/foundations once (otherwise they'd be duplicated per subarray).
  const canopyRoofsDone = new Set<string>();
  for (const sa of store.subArrays) {
    const siteLat = (store.locationData?.lat ?? store.projectOrigin?.lat ?? store.latitude) || 28.6;
    const siteLng = (store.locationData?.lng ?? store.projectOrigin?.lng) || 77.2;
    const roof = store.roofs.find((r: any) => r.id === sa.roofId);
    const config = resolveMountingConfig(sa, { lat: siteLat, lng: siteLng }, roof);
    const draft = generateStructure({
      subArray: sa,
      moduleSpec: MODULE_DATABASE.find((m: any) => m.id === sa.moduleSpecId) || primaryModuleSpec,
      pxPerMeter: store.pxPerMeter || 25,
      baseElevationM: roof?.baseHeight || 3,
      siteLat,
      siteLng,
      roof,
      terrain: store.siteTerrain?.slopePercent > 0 ? store.siteTerrain : undefined,
      terrainSampler: store.demSurface ? (x: number, z: number) => store.demSurface.elevationAt(x, z) : undefined,
    });
    const skipCanopy = !!roof && canopyRoofsDone.has(roof.id);
    const subBom = generateBOM(draft, sa, config, roof, { pxPerMeter: store.pxPerMeter || 25 }, { skipCanopy });
    if (roof && (roof.structureType === 'carport' || roof.structureType === 'bike_shelter')) {
      canopyRoofsDone.add(roof.id);
    }

    for (const item of subBom) {
      const key = `${item.category}|${item.description}`;
      if (!structMap.has(key)) {
        structMap.set(key, { ...item, make: 'Standard Structural / OEM' });
      } else {
        const prev = structMap.get(key)!;
        prev.quantity = round(prev.quantity + item.quantity);
        if (prev.totalWeightKg !== undefined && item.totalWeightKg !== undefined) {
          prev.totalWeightKg = round(prev.totalWeightKg + item.totalWeightKg);
        }
      }
    }
  }

  // ─── 7B. Standalone Carport & Bike Shelter Canopy Structures ─────────────────
  for (const r of (store.roofs || [])) {
    if ((r.structureType === 'carport' || r.structureType === 'bike_shelter') && !store.subArrays.some((sa: any) => sa.roofId === r.id)) {
      const isBike = r.structureType === 'bike_shelter';
      const maxSpan = isBike ? 3.5 : 5.0;
      let totalPillars = 0;
      let totalPerimeterSpanM = 0;

      if (r.vertices && r.vertices.length > 0) {
        const n = r.vertices.length;
        const px = store.pxPerMeter || 25;
        for (let i = 0; i < n; i++) {
          const v1 = r.vertices[i];
          const v2 = r.vertices[(i + 1) % n];
          const dist = Math.hypot(v2.x - v1.x, v2.y - v1.y) / px;
          totalPerimeterSpanM += dist;
          totalPillars += Math.max(1, Math.floor(dist / maxSpan));
        }
      } else {
        totalPillars = isBike ? 4 : 6;
        totalPerimeterSpanM = isBike ? 14 : 24;
      }

      const h = (r.baseHeight || (isBike ? 2.3 : 3.0)) + (r.height || 0.2);
      const totalPillarLengthM = totalPillars * h;

      const itemsToAdd: BOMItem[] = [
        { category: 'structural', description: isBike ? 'Bike Shelter Support Columns (Galvanized Steel, 160mm)' : 'Carport Support Columns (Heavy Galvanized Steel, 280mm)', unit: 'm', quantity: round(totalPillarLengthM), totalWeightKg: round(totalPillarLengthM * (isBike ? 18 : 30)), notes: `${totalPillars} columns (@ ~${round(h)}m height)`, make: 'Standard OEM Steel / Tata Structura' },
        { category: 'structural', description: isBike ? 'Bike Shelter Main Rafters & Beams (100x120mm Steel)' : 'Carport Main Rafters & Under-Beams (200x240mm Steel)', unit: 'm', quantity: round(totalPerimeterSpanM), totalWeightKg: round(totalPerimeterSpanM * (isBike ? 15 : 28)), notes: `Canopy perimeter & primary framing`, make: 'Standard OEM Steel / Tata Structura' },
        { category: 'foundation', description: isBike ? 'Bike Shelter Foundation Pedestals (350x300mm Concrete)' : 'Carport Reinforced Concrete Foundations / Pedestals (600x300mm)', unit: 'pcs', quantity: totalPillars, totalWeightKg: round(totalPillars * (isBike ? 65 : 180)), notes: `1 reinforced concrete pedestal per column`, make: 'On-site Civil Construction / M25 Concrete' },
        { category: 'fasteners', description: isBike ? 'M12x150mm Anchor Bolt Sets (Base Plate)' : 'M16x200mm Heavy Duty Anchor Bolt Sets (Column Base)', unit: 'pcs', quantity: totalPillars * 4, totalWeightKg: round(totalPillars * 4 * 0.4), notes: `4 anchor bolts per column base plate`, make: 'Standard OEM High Tensile / Hilti' }
      ];

      for (const item of itemsToAdd) {
        const key = `${item.category}|${item.description}`;
        if (!structMap.has(key)) structMap.set(key, item);
        else {
          const prev = structMap.get(key)!;
          prev.quantity = round(prev.quantity + item.quantity);
          if (prev.totalWeightKg !== undefined && item.totalWeightKg !== undefined) prev.totalWeightKg = round(prev.totalWeightKg + item.totalWeightKg);
        }
      }
    }
  }

  for (const item of structMap.values()) {
    // Label structure categories nicely
    let catLabel = item.category as string;
    if (item.category === 'structural') catLabel = 'Mounting Structure - Structural Members';
    else if (item.category === 'rails') catLabel = 'Mounting Structure - Aluminum/Steel Rails';
    else if (item.category === 'fasteners') catLabel = 'Mounting Structure - Fasteners & Clamps';
    else if (item.category === 'foundation') catLabel = 'Mounting Structure - Foundations & Ballast';

    items.push({
      ...item,
      category: catLabel,
      make: item.make || 'Standard Structural / OEM'
    });
  }

  // ─── 8. Balance of System — Conduits, Trays & Safety Gear ────────────────────
  if (systemKw > 0) {
    const conduitLen = round(totalDcWireMeters * 0.35 + 20);
    items.push({
      category: 'Safety & Consumables',
      description: 'UPVC Rigid Conduit Pipe (20mm / 25mm Heavy Duty, UV Stabilized per IS 9537 Part 3)',
      make: 'Precision / AKG / Finolex',
      unit: 'mtr',
      quantity: conduitLen,
      unitWeightKg: 0.18,
      totalWeightKg: round(conduitLen * 0.18),
      notes: 'For weatherproof routing of DC string cables across roof parapets and surface walls.'
    });

    const trayLen = round(store.subArrays.length * 12 + 10);
    items.push({
      category: 'Safety & Consumables',
      description: 'Hot Dip Galvanized / UPVC Perforated Cable Tray (100x50x1.5 mm with Snap-on Cover)',
      make: 'Standard GI / Legrand / OBO',
      unit: 'mtr',
      quantity: trayLen,
      unitWeightKg: 1.8,
      totalWeightKg: round(trayLen * 1.8),
      notes: 'For organized home-run cable routing across long rooftop spans per IS 2629.'
    });

    const flexLen = round(store.subArrays.length * 6 + 10);
    items.push({
      category: 'Safety & Consumables',
      description: 'Flexible Polyamide Corrugated Conduit (20mm / 25mm UV Resistant with Glands)',
      make: 'Precision / Hensel / OBO',
      unit: 'mtr',
      quantity: flexLen,
      unitWeightKg: 0.12,
      totalWeightKg: round(flexLen * 0.12),
      notes: 'For flexible cable transition from tracking/fixed array tables into rigid cable trays.'
    });

    const tieCount = round(totalModules * 2 + 50);
    items.push({
      category: 'Safety & Consumables',
      description: 'UV Stabilized Weather Resistant Cable Ties & SS 316 Metal Zip Ties (300x4.8 mm)',
      make: 'HellermannTyton / 3M / Standard',
      unit: 'pcs',
      quantity: tieCount,
      unitWeightKg: 0.003,
      totalWeightKg: round(tieCount * 0.003),
      notes: 'For dressing string wires cleanly along mounting structure rails without sagging.'
    });

    const hwCount = round(totalModules * 2 + 100);
    items.push({
      category: 'Safety & Consumables',
      description: 'Hardware Consumables Kit (SS 304 Screws, Gitti, Rawl Plugs, Sealing Silicon & PVC Insulation Tapes)',
      make: 'Standard SS304 / Pidilite / 3M',
      unit: 'Lot',
      quantity: 1,
      unitWeightKg: round(hwCount * 0.01),
      totalWeightKg: round(hwCount * 0.01),
      notes: 'Assorted hardware and IP65 weatherproof silicone sealants for roof penetrations and cable saddles.'
    });

    const invCount = effectiveInverterCount;
    items.push({
      category: 'Safety & Consumables',
      description: 'Danger & Warning Signage Boards (230V AC / 415V AC / 1000V DC Solar Array per IS 2551 & CEA rules)',
      make: 'Standard Acrylic / ACP',
      unit: 'Nos',
      quantity: invCount + 3,
      unitWeightKg: 0.3,
      totalWeightKg: round((invCount + 3) * 0.3),
      notes: 'Mandatory safety signage placed at ACDB, DCDB, inverter stations, and roof entry points.'
    });

    items.push({
      category: 'Safety & Consumables',
      description: 'Lockout / Tagout (LOTO) Electrical Safety Kit (with Padlocks, Hasps & Warning Tags)',
      make: 'Standard Safety',
      unit: 'Set',
      quantity: 1,
      unitWeightKg: 1.2,
      totalWeightKg: 1.2,
      notes: 'Essential O&M safety kit for isolating solar plant switchgear during maintenance.'
    });

    const feCount = Math.max(1, Math.ceil(systemKw / 50));
    items.push({
      category: 'Safety & Consumables',
      description: 'Fire Extinguisher — CO2 Type (4.5 kg capacity with Wall Bracket & Discharge Horn per IS 2878)',
      make: 'Ceasefire / Safex / Minimax',
      unit: 'Nos',
      quantity: feCount,
      unitWeightKg: 12.5,
      totalWeightKg: round(feCount * 12.5),
      notes: 'Class C/E electrical fire suppression unit located adjacent to inverter & distribution panels.'
    });
  }

  // ─── 7. SCADA, Aux Power & Water Cleaning (EPC Sizing) ──────────────────────────
  const isTracker = store.subArrays[0]?.mountingConfig?.structureType === 'sat_single_axis';
  const trackerCount = isTracker ? store.subArrays.reduce((sum: number, sa: any) => sum + (sa.trackerRowsCount || 10), 0) : 0;
  
  const auxSizing = calculateAuxPowerSizing({
    systemKwp: systemKw,
    trackerCount: trackerCount,
    autonomyHours: store.civilConfig?.upsAutonomyHours || 4.0,
    batteryVoltage: store.civilConfig?.upsBatteryVoltage || 48.0,
    litersPerModule: store.civilConfig?.waterLitersPerModule || 4.0,
    cleaningCyclesPerYear: store.civilConfig?.cleaningCyclesPerYear || 24,
    inverterCount: effectiveInverterCount,
    gridVoltageKv: store.mvConfig?.voltageGradeKv || 11.0,
    structureType: store.subArrays[0]?.mountingConfig?.structureType || 'fixed_tilt_double',
    moduleCount: totalModules || 100,
  });

  // Add Aux step-down Transformer
  items.push({
    category: 'Substation & Aux Power',
    description: `Auxiliary Step-down Power Transformer - ${auxSizing.auxTransformerKva} kVA (415V/230V, Dyn11, ONAN, Outdoor)`,
    make: 'Schneider / ABB / Voltamp',
    unit: 'Nos',
    quantity: 1,
    unitWeightKg: auxSizing.auxTransformerKva * 12,
    totalWeightKg: auxSizing.auxTransformerKva * 12,
    notes: `Provides auxiliary power for tracker motors, CCTV, lighting, and UPS chargers.`
  });

  // Add UPS Battery Bank
  items.push({
    category: 'Substation & Aux Power',
    description: `SCADA UPS Backup Battery Bank - ${auxSizing.upsBatteryAh} Ah (${store.civilConfig?.upsBatteryVoltage || 48}V DC System, VRLA Gel Maintenance-free)`,
    make: 'Exide / Amara Raja / Luminous',
    unit: 'Nos',
    quantity: 1,
    unitWeightKg: auxSizing.upsBatteryAh * 0.35 * ((store.civilConfig?.upsBatteryVoltage || 48) === 110 ? 4.0 : 1.0),
    totalWeightKg: round(auxSizing.upsBatteryAh * 0.35 * ((store.civilConfig?.upsBatteryVoltage || 48) === 110 ? 4.0 : 1.0)),
    notes: `Provides ${store.civilConfig?.upsAutonomyHours || 4.0} hours autonomy for critical communication networks.`
  });

  // Add Module Cleaning Water Storage Tank
  items.push({
    category: 'Water Cleaning & Infrastructure',
    description: `Raw Water Storage Tank - ${auxSizing.waterTankL} Litres (Heavy-duty Triple Layer LLDPE Tank)`,
    make: 'Sintex / Supreme / Plasto',
    unit: 'Nos',
    quantity: 1,
    unitWeightKg: auxSizing.waterTankL * 0.04,
    totalWeightKg: round(auxSizing.waterTankL * 0.04),
    notes: `Holds 2 full washing cycles of raw water for module cleaning (${auxSizing.waterPerWashL} Litres per wash).`
  });

  // Add Safety Signages schedule
  auxSizing.signages.forEach(sign => {
    items.push({
      category: 'Safety & Consumables',
      description: `${sign.description} (${sign.material}, ${sign.dimensionsMm}mm)`,
      make: 'Safety Standards Presets',
      unit: 'Nos',
      quantity: sign.quantity,
      unitWeightKg: 0.4,
      totalWeightKg: round(sign.quantity * 0.4),
      notes: `Compliant with ${sign.standard} safety requirements.`
    });
  });

  return items;
}
