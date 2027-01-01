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
import { dcSystemVoltage, generateSLDConfiguration } from '../../../utils/sld-calculator';
import { calculateAuxPowerSizing } from './AuxPowerUpsEngine';
import { calculate3PhaseVoltageDrop, calculateShortCircuitFaultLevel } from './ThreePhaseElectrical';
import { checkSelectivity } from './ProtectionCoordination';
import { calculateArcFlashHazard } from './ArcFlashEngine';
import { calculateRadialLoadFlow } from './LoadFlowEngine';
import { sizeBESS } from './BESSEngine';
import { calculateTrenchingAndConduit } from './CableRoutingEngine';
import { calculateEnclosureThermalSizing } from './ThermalEnclosureEngine';

function round(val: number, decimals: number = 1): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

/**
 * Generates a comprehensive, bankable engineering Bill of Materials for the entire project.
 */
/** Datasheet efficiencies are stored as fractions (0.984), some as percentages (98.4). */
const percent = (value: number | undefined, fallback: number) =>
  Number((!value ? fallback : value <= 1 ? value * 100 : value).toFixed(2));

export function generateUnifiedProjectBOM(store: any): BOMItem[] {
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

  if (effectiveInverters && effectiveInverters.length > 0) {
    for (const inv of effectiveInverters) {
      if (inv.strings && inv.strings.length > 0) {
        for (const str of inv.strings) {
          totalStrings++;
          const len = calculateStringWireLength3D(store, inv, str);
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
      tempCoeffVoc: primaryModuleSpec?.tempCoeffVoc || -0.0028
    };
    const invSpecs: any = {
      capacityKw: primaryInverterSpec?.capacityKw || systemKw,
      maxInputVoltage: primaryInverterSpec?.maxInputVoltage || 1000,
      mpptCount: primaryInverterSpec?.mpptCount || 2,
      phase: /three|triple|3/i.test(String(primaryInverterSpec?.phase ?? '')) ? 'Three' : 'Single'
    };
    
    const sldConfig = generateSLDConfiguration(systemKw, totalModules, panelSpecs, invSpecs);
    const invCount = effectiveInverterCount;

    // DC Combiner Box
    const dcdbDesc = totalStrings <= 2 ? '2 IN 2 OUT' : totalStrings <= 4 ? '4 IN 4 OUT' : totalStrings <= 6 ? '6 IN 6 OUT' : '8 IN 8 OUT';
    items.push({
      category: 'BOS - Protection & Switchgear',
      description: `DC Combiner Box (DCDB) ${dcdbDesc} with IP65 Polycarbonate Enclosure, ${dcSystemVoltage(invSpecs.maxInputVoltage)}V DC Fuses, Isolator & Type II SPD`,
      make: 'Elmex / Hensel / Havells',
      unit: 'Nos',
      quantity: invCount,
      unitWeightKg: 3.5,
      totalWeightKg: round(invCount * 3.5),
      notes: 'Compliant with IEC 61439-2 / IS 16242. Includes string overcurrent protection and surge arrestors.'
    });

    // AC Distribution Box
    const acdbRating = systemKw <= 5 ? '32A' : systemKw <= 15 ? '63A' : systemKw <= 30 ? '100A' : systemKw <= 60 ? '160A' : '250A';
    items.push({
      category: 'BOS - Protection & Switchgear',
      description: `AC Distribution Box (ACDB) ${acdbRating} (${invSpecs.phase}-Phase) with IP65 Enclosure, Type II SPD, MCB/MCCB & Indication Lamps`,
      make: 'Havells / Schneider / ABB / Siemens',
      unit: 'Nos',
      quantity: invCount,
      unitWeightKg: 5.0,
      totalWeightKg: round(invCount * 5.0),
      notes: 'Compliant with IS 732 / IEC 60947. Provides AC grid isolation and over-voltage surge protection.'
    });

    // Individual SLD protection switchgear devices
    if (sldConfig.protectionDevices) {
      for (const dev of sldConfig.protectionDevices) {
        items.push({
          category: 'BOS - Protection & Switchgear',
          description: `${dev.type} Switchgear — ${dev.location} (${dev.rating})`,
          make: 'Havells / Schneider / ABB / L&T',
          unit: 'Nos',
          quantity: dev.quantity || 1,
          unitWeightKg: dev.type === 'MCCB' ? 1.5 : 0.3,
          totalWeightKg: round((dev.quantity || 1) * (dev.type === 'MCCB' ? 1.5 : 0.3)),
          notes: `Standard compliance: ${dev.standard || 'IS / IEC'}`
        });
      }
    }

    // ─── 5. BOS — AC Wiring ────────────────────────────────────────────────────
    // AC run lengths are measured from the actual inverter positions on the
    // canvas (run to nearest wall + vertical drop + meter-room allowance)
    // instead of the previous fixed 35m estimate. Falls back to estimates
    // when no inverters are placed on the canvas yet.
    if (sldConfig.acCables) {
      const acRoute = calculateAcCableRoute3D(store);
      const measuredGridRunM = acRoute.totalM > 0 ? acRoute.totalM : 35;
      const routeNote = acRoute.totalM > 0 ? acRoute.note : 'Estimated (no inverter positions placed yet)';
      for (const acCable of sldConfig.acCables) {
        const isInverterTail = acCable.location.includes('Inverter to');
        // Inverter→ACDB: short tail, ACDB mounted adjacent to each inverter.
        const len = isInverterTail ? invCount * 3 : round(measuredGridRunM);
        const isArmoured = acCable.cableSize.toLowerCase().includes('armoured') || systemKw > 10;
        const unitWt = acCable.cableSize.includes('25') ? 0.65 : acCable.cableSize.includes('16') ? 0.45 : acCable.cableSize.includes('10') ? 0.30 : 0.20;
        items.push({
          category: 'BOS - AC Wiring',
          description: `AC Power Cable ${acCable.cableSize} (${acCable.type}${isArmoured ? ', Armoured XLPE' : ''}) — ${acCable.location}`,
          make: 'Polycab / Havells / Finolex / KEI',
          unit: 'mtr',
          quantity: len,
          unitWeightKg: unitWt,
          totalWeightKg: round(len * unitWt),
          notes: `Sized for max voltage drop < ${acCable.voltageDrop || 1}% per IS 8130 / IEC 60228. ${isInverterTail ? 'ACDB adjacent to inverter (3m tail each).' : routeNote}.`
        });
      }
    }

    // ─── 5B. Electrical Analysis — SC study, coordination, arc-flash, load-flow ─
    // Runs a short-circuit study at the ACDB, a 3-phase voltage-drop check on
    // the measured AC run, MCB↔MCCB selectivity, a radial load-flow, and an
    // IEEE-1584-style arc-flash hazard — turning the switchgear BOM lines into
    // engineering-verified selections.
    {
      const acRouteEl = calculateAcCableRoute3D(store);
      const runM = acRouteEl.totalM > 0 ? acRouteEl.totalM : 35;
      const isThree = invSpecs.phase === 'Three';
      const vll = isThree ? 400 : 230;
      const pf = 0.95;
      const systemCurrentA = (systemKw * 1000) / (isThree ? Math.sqrt(3) * vll * pf : vll * pf);

      // Cu cable table: [size mm², ampacity A, resistance Ω/km]
      const CABLES: Array<[number, number, number]> = [
        [4, 32, 4.61], [6, 41, 3.08], [10, 57, 1.83], [16, 76, 1.15],
        [25, 101, 0.727], [35, 125, 0.524], [50, 151, 0.387], [70, 192, 0.268], [95, 232, 0.193],
      ];
      const chosen = CABLES.find(c => c[1] >= systemCurrentA * 1.25) || CABLES[CABLES.length - 1];

      const vd = calculate3PhaseVoltageDrop({
        voltageLineToLineV: vll, currentA: systemCurrentA, lengthM: runM,
        resistanceOhmsPerKm: chosen[2], powerFactor: pf, maxAllowableVDPct: 2,
      });

      const cableROhms = (chosen[2] * runM) / 1000;
      const sc = calculateShortCircuitFaultLevel({
        voltageLineToLineV: vll, sourceMva: 1.0, transformerImpedancePct: 5,
        cableResistanceOhms: cableROhms, cableReactanceOhms: (0.08 * runM) / 1000,
        switchgearIcuKa: 36,
      });

      const mainRatingA = parseInt(acdbRating) || 63;
      const invCurrentA = systemCurrentA / Math.max(invCount, 1);
      const sel = checkSelectivity({
        downstreamDevice: {
          id: 'inv-mcb', name: 'Inverter MCB', type: 'mccb-thermal-mag',
          nominalCurrentA: Math.max(16, Math.ceil(invCurrentA * 1.25)),
          magneticPickupIm: 8, breakingCapacityKa: 10,
        },
        upstreamDevice: {
          id: 'main-mccb', name: 'Main MCCB', type: 'mccb-thermal-mag',
          nominalCurrentA: mainRatingA, magneticPickupIm: 8, breakingCapacityKa: 36,
        },
        maxFaultCurrentA: sc.shortCircuitCurrentIscKa * 1000,
      });

      const arc = calculateArcFlashHazard({
        equipmentId: 'ACDB / Main LV Board', systemVoltageV: vll,
        boltedFaultCurrentKa: sc.shortCircuitCurrentIscKa, clearingTimeSec: 0.08,
      });

      // Radial load-flow: grid (slack) → ACDB → inverter tails.
      const kwPerInv = systemKw / Math.max(invCount, 1);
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
          { id: 'main', fromBusId: 'grid', toBusId: 'acdb', resistanceOhms: cableROhms, reactanceOhms: (0.08 * runM) / 1000, ratedCurrentA: chosen[1] },
          ...Array.from({ length: Math.max(invCount, 1) }, (_, i) => ({
            id: `tail${i}`, fromBusId: 'acdb', toBusId: `inv${i}`,
            resistanceOhms: (3.08 * 3) / 1000, ratedCurrentA: 41,
          })),
        ],
        slackBusId: 'grid',
      });
      const maxLoading = lf.isConverged ? Math.max(...lf.branchResults.map(b => b.loadingPct)) : 0;
      const totalLossKw = lf.isConverged ? lf.branchResults.reduce((s, b) => s + b.activeLossKw, 0) : 0;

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
          + `Main run ${chosen[0]} mm² Cu: ΔV ${vd.voltageDropPct}% (${vd.isCompliant ? '≤2% OK' : 'OVER LIMIT'}, max ${vd.maxLengthM} m). `
          + `Selectivity MCB↔MCCB: ${sel.coordinationStatus} `
          + `Load-flow: ${lf.isConverged ? `max branch loading ${round(maxLoading)}%, AC losses ${round(totalLossKw * 100) / 100} kW` : 'did not converge'}.`,
      });
    }

    // ─── 5C. Underground Cable Trenching (ground mounts) ────────────────────────
    // Ground-mount AC/DC runs go underground: size the conduit for the actual
    // conductor bundle (NEC 40% fill), and quantify excavation, sand bedding
    // and warning tape from the measured route length.
    const hasGroundMount = store.subArrays.some((sa: any) =>
      sa.templateType === 'ground_mount'
      || ['fixed_tilt_single', 'fixed_tilt_double', 'sat_single_axis'].includes(sa.mountingConfig?.structureType));
    if (hasGroundMount) {
      const acRouteTr = calculateAcCableRoute3D(store);
      const trenchLen = Math.max(15, acRouteTr.totalM > 0 ? acRouteTr.totalM : 35);
      const trench = calculateTrenchingAndConduit({
        trenchLengthM: trenchLen,
        conductors: [
          { name: 'AC phase Cu/XLPE', quantity: invSpecs.phase === 'Three' ? 4 : 2, outerDiameterMm: 14 },
          { name: 'Earth continuity', quantity: 1, outerDiameterMm: 9 },
        ],
      });
      for (const t of trench.bom) {
        items.push({
          category: 'BOS - Civil & Trenching',
          description: t.description,
          make: 'On-site Civil / Standard HDPE',
          unit: t.unit,
          quantity: t.quantity,
          notes: `Conduit ${trench.selectedConduitTradeSize}, fill ${trench.actualConduitFillPct}% (${trench.isConduitFillCompliant ? 'NEC OK' : 'OVER-FILL'}). Trench ${trenchLen} m.`,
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
