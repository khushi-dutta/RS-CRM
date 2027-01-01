// =============================================================================
// Cable Schedule & Drum Allocation Deliverable Engine
//
// Synthesizes a numbered engineering cable schedule:
//   - Cable Tag, From/To, Cable Type, size, cores, route length, laying method
//   - Drum allocation (e.g. 500m drums, remaining lengths, drum IDs)
//   - Termination schedule detail (lugs, gland sizing)
// =============================================================================

export interface CableScheduleRecord {
  tag: string;
  from: string;
  to: string;
  type: string;
  voltageGrade: string;
  conductorMaterial: 'Copper' | 'Aluminum';
  sizeSqMm: number;
  cores: string;
  lengthM: number;
  layingMethod: string;
  drumId: string;
  lugType: string;
  glandSize: string;
}

export function generateCableSchedule(store: any): CableScheduleRecord[] {
  const records: CableScheduleRecord[] = [];
  const subArrays = store.subArrays || [];
  const inverters = store.inverters || [];
  const projectConfig = store.projectConfig || {};
  const isUtility = projectConfig?.type === 'utility';

  let cableCounter = 1;
  let drumCounter = 1;
  let currentDrumLeftover = 500; // 500m per standard drum length

  function getDrumAllocation(len: number): string {
    if (len > currentDrumLeftover) {
      drumCounter++;
      currentDrumLeftover = 500 - len;
    } else {
      currentDrumLeftover -= len;
    }
    return `DRUM-00${drumCounter}`;
  }

  // 1. DC Solar Cables (Strings to Combiners/Inverters)
  subArrays.forEach((sa: any, saIdx: number) => {
    const modulesCount = sa.modules?.length || 0;
    const stringsCount = Math.ceil(modulesCount / 28) || 2; // assume ~28 panels per string
    const targetInvId = sa.inverterId || (inverters[0]?.id ? `inv-${inverters[0].id}` : 'Inverter-1');

    for (let s = 1; s <= stringsCount; s++) {
      // 2 runs per string (positive and negative)
      const lengths = [45, 45]; // typical average string wire run in meters
      lengths.forEach((len, idx) => {
        const polarity = idx === 0 ? 'POS' : 'NEG';
        const tag = `C-DC-SA${saIdx + 1}-STR${s}-${polarity}`;
        
        records.push({
          tag,
          from: `SubArray #${saIdx + 1} Table String #${s}`,
          to: `Inverter ${targetInvId}`,
          type: 'XLPO Solar PV Cable (Single Core, UV Resistant)',
          voltageGrade: '1.5 kV DC',
          conductorMaterial: 'Copper',
          sizeSqMm: 4,
          cores: '1C',
          lengthM: len,
          layingMethod: 'Conduit along Structure / Direct Buried',
          drumId: getDrumAllocation(len),
          lugType: 'MC4 Connector / Copper Pin Lug 4sq.mm',
          glandSize: 'M12 Cable Gland',
        });
      });
    }
  });

  // 2. LV AC Cables (Inverters to Main AC Switchboard)
  inverters.forEach((inv: any, idx: number) => {
    const kw = inv.capacityKw || 100;
    const len = 40 + idx * 5; // variable length based on distance to main panel
    const tag = `C-AC-INV-${idx + 1}`;
    
    // Size based on power
    let size = 50;
    let material: 'Copper' | 'Aluminum' = 'Copper';
    let cores = '4C';
    let lug = 'Cu Tubular Lug 50 sq.mm';
    let gland = 'M32 Cable Gland';
    
    if (kw > 150) {
      size = 185;
      material = 'Aluminum';
      lug = 'Al-Cu Bi-metallic Lug 185 sq.mm';
      gland = 'M50 Cable Gland';
    } else if (kw > 50) {
      size = 95;
      material = 'Aluminum';
      cores = '4C';
      lug = 'Al-Cu Bi-metallic Lug 95 sq.mm';
      gland = 'M40 Cable Gland';
    }

    records.push({
      tag,
      from: `Inverter #${idx + 1} (${kw} kW)`,
      to: 'Main AC Switchboard (ACDB)',
      type: 'AYFY / YWY PVC Insulated Armoured Power Cable',
      voltageGrade: '1.1 kV AC',
      conductorMaterial: material,
      sizeSqMm: size,
      cores,
      lengthM: len,
      layingMethod: 'Direct Buried in Excavated Sand-Bedded Trench',
      drumId: getDrumAllocation(len),
      lugType: lug,
      glandSize: gland,
    });
  });

  // 3. LV AC Switchboard to Transformer
  if (inverters.length > 0) {
    const len = 15; // close spacing
    const tag = `C-AC-SWB-TX`;
    const ratingKva = subArrays.reduce((s: number, sa: any) => s + (sa.modules?.length || 0) * 0.550, 0) || 500;
    const size = ratingKva > 1500 ? 300 : 185;
    
    records.push({
      tag,
      from: 'Main AC Switchboard (ACDB)',
      to: 'Main Step-Up Inverter Duty Transformer',
      type: 'AYFY PVC Armoured Heavy Duty Power Cable',
      voltageGrade: '1.1 kV AC',
      conductorMaterial: 'Aluminum',
      sizeSqMm: size,
      cores: '3.5C (Multiple runs of 4x 1C)',
      lengthM: len,
      layingMethod: 'Concrete Built Cable Trench with Cable Trays',
      drumId: getDrumAllocation(len),
      lugType: `Al-Cu Bi-metallic Lug ${size} sq.mm`,
      glandSize: ratingKva > 1500 ? 'M63 Cable Gland' : 'M50 Cable Gland',
    });
  }

  // 4. MV Transformer to Grid PCC
  if (inverters.length > 0) {
    const len = 150; // utility scale distance to grid
    const tag = `C-MV-TX-PCC`;
    const voltageGrade = store.mvConfig?.voltageGradeKv === 33 ? '33 kV' : '11 kV';
    const cores = '3C';
    const size = store.mvConfig?.voltageGradeKv === 33 ? 120 : 185;
    
    records.push({
      tag,
      from: 'Main Step-Up Inverter Duty Transformer',
      to: 'Utility Point of Common Coupling (Grid PCC)',
      type: 'A2XWY XLPE Insulated Armoured MV Power Cable',
      voltageGrade,
      conductorMaterial: 'Aluminum',
      sizeSqMm: size,
      cores,
      lengthM: len,
      layingMethod: 'Direct Buried in Excavated Trench with Protection Bricks',
      drumId: getDrumAllocation(len),
      lugType: `MV Outdoor Heat Shrinkable Termination Lug ${size} sq.mm`,
      glandSize: 'M63 Cable Gland with Shroud',
    });
  }

  return records;
}

export function exportCableScheduleCsv(records: CableScheduleRecord[]): string {
  let csv = `Cable Tag,Source (From),Destination (To),Cable Type,Voltage Grade,Conductor,Size (sq.mm),Cores,Route Length (m),Laying Method,Drum Allocation,Lug Type,Gland Sizing\n`;
  for (const r of records) {
    csv += `"${r.tag}","${r.from}","${r.to}","${r.type}","${r.voltageGrade}","${r.conductorMaterial}",${r.sizeSqMm},"${r.cores}",${r.lengthM},"${r.layingMethod}","${r.drumId}","${r.lugType}","${r.glandSize}"\n`;
  }
  return csv;
}
