# Professional Wire Size Calculator

## Overview

The Wire Size Calculator is a comprehensive, standards-compliant cable sizing tool integrated into the Solar Studio. It provides accurate recommendations for DC and AC cable sizing based on Indian and International standards.

## Features

### 🎯 Core Capabilities

1. **Three Installation Types:**
   - DC String Cable (Panel to Combiner)
   - DC Main Cable (Combiner to Inverter)
   - AC Cable (Inverter to Grid)

2. **Material Selection:**
   - Copper conductors
   - Aluminium conductors

3. **Environmental Factors:**
   - Ambient temperature derating
   - Cable grouping/conduit derating
   - Adjustable voltage drop limits

4. **Comprehensive Results:**
   - Minimum cross-section for voltage drop
   - Required ampacity after derating
   - Recommended cable size (from standard sizes)
   - Actual voltage drop calculation
   - Safety status indication

### 📊 Calculation Methods

#### 1. Design Current
```
Design Current = Operating Current × 1.25 (Safety Factor per NEC/IEC)
```

#### 2. Voltage Drop Calculation
```
Minimum Area = (ρ × 2L × I) / ΔV

Where:
- ρ = Resistivity at 70°C operating temp
  - Copper: 0.021 Ω·mm²/m
  - Aluminium: 0.033 Ω·mm²/m
- L = One-way cable length (meters)
- I = Operating current (A)
- ΔV = Allowable voltage drop (V)
```

#### 3. Ampacity Calculation
```
Required Ampacity = Design Current / Total Derating Factor

Total Derating = Temperature Derating × Grouping Derating
```

##### Temperature Derating (XLPE 90°C cable):
| Ambient Temp | Derating Factor |
|--------------|----------------|
| ≤ 30°C       | 1.00           |
| 40°C         | 0.91           |
| 45°C         | 0.87           |
| ≥ 50°C       | 0.82           |

##### Grouping Derating (Cables in Conduit):
| Cables in Conduit | Derating Factor |
|-------------------|----------------|
| 2                 | 0.80           |
| 3-4               | 0.70           |
| 5-6               | 0.65           |
| 7+                | 0.55           |

#### 4. Standard Cable Sizes (mm²)
```
2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120
```

The calculator automatically selects the smallest standard size that satisfies BOTH voltage drop and ampacity requirements.

### 🔌 Cable Specifications by Type

#### DC String Cable (Panel to Combiner)
- **Material:** Copper or Aluminium
- **Construction:** Single Core
- **Insulation:** XLPE 90°C
- **Voltage Rating:** 1.8 kV
- **Standards:** EN 50618 / IEC 62930
- **Features:**
  - UV & Weather Resistant
  - Sunlight resistant outer sheath
  - Halogen-free option available
- **Recommended Drop:** ≤ 1.5%

#### DC Main Cable (Combiner to Inverter)
- **Material:** Copper or Aluminium
- **Construction:** Single Core
- **Insulation:** XLPE 90°C
- **Voltage Rating:** 1.8 kV
- **Standards:** EN 50618 / IEC 62930
- **Features:**
  - Low smoke, halogen-free (LSZH) optional
  - Flame retardant
- **Recommended Drop:** ≤ 1.0%

#### AC Cable (Inverter to Grid)
- **Material:** Copper or Aluminium
- **Construction:** 3-Core (Single Phase) or 4-Core (Three Phase)
- **Insulation:** PVC/XLPE 90°C
- **Voltage Rating:** 1.1 kV
- **Standards:** IS 694 / IEC 60502
- **Features:**
  - FR-LSH Grade for safety
  - Flame retardant
  - Low smoke, halogen-free
- **Recommended Drop:** ≤ 1.0%

## Standards Referenced

### Indian Standards
- **IS 694:2010** - PVC Insulated Cables for Working Voltages up to 1100V
- **IS 732** - Indian Standard - Code for Electrical Wiring
- **IS 3043** - Indian Standard - Earthing
- **CEA 2013** - Central Electricity Authority - Installation & Safety of Utilization

### International Standards
- **IEC 60364-7-712** - Solar Photovoltaic (PV) Power Supply Systems
- **IEC 62930 / EN 50618** - DC Cables for Photovoltaic Systems
- **IEC 60502** - Power Cables with Extruded Insulation
- **NEC Article 690** - Solar Photovoltaic Systems (USA reference)

## User Interface

### How to Access
1. Open Solar Studio
2. Click the Wire Size Calculator icon (🔌) in the Left Toolbar
3. The modal opens with default values

### Input Parameters

#### Required Inputs:
- **Installation Type:** Auto-adjusts default values
- **System Voltage (V):** Voc for DC, AC voltage for AC cables
- **Operating Current (A):** Isc for DC, rated current for AC
- **Cable Length (m):** One-way distance

#### Optional Inputs:
- **Conductor Material:** Copper (default) or Aluminium
- **Max Voltage Drop (%):** Default 1.0% for DC main/AC, 1.5% for DC string
- **Ambient Temperature (°C):** Default 45°C (Indian roof conditions)
- **Cables in Conduit:** Default 2 (positive & negative)

### Output Display

#### Status Indicator:
- **✓ SAFE - Within Limits** (Green) - Voltage drop ≤ allowable limit
- **⚠ WARNING - Exceeds Voltage Drop Limit** (Red) - Increase cable size

#### Calculation Results:
1. **Design Current (125% Factor):** Safety-factored current
2. **Min Cross-Section (VD Limit):** Minimum area for voltage drop requirement
3. **Required Ampacity (After Derating):** Current capacity needed after environmental derating
4. **Recommended Cable Size** (Highlighted in green) - Final recommendation
5. **Actual Voltage Drop:** Both voltage and percentage

#### Additional Information:
- Derating factors applied
- Cable specification summary
- Copy results to clipboard button

## Usage Examples

### Example 1: DC String Cable
**Scenario:** 10 panels in series, 20m from combiner

**Inputs:**
- Type: DC String Cable
- Voltage: 600V (Voc)
- Current: 10A (Isc)
- Length: 20m
- Material: Copper
- Allowable Drop: 1.5%
- Ambient: 45°C
- Cables in Conduit: 2

**Results:**
- Design Current: 12.5A
- Min Area (VD): 4.67 mm²
- Required Ampacity: 18.01A
- **Recommended: 6 mm²**
- Actual Drop: 5.6V (0.93%)
- Status: ✓ SAFE

### Example 2: DC Main Cable
**Scenario:** Combiner to inverter, 6 strings, 15m distance

**Inputs:**
- Type: DC Main Cable
- Voltage: 650V (Voc)
- Current: 60A (Total Isc)
- Length: 15m
- Material: Copper
- Allowable Drop: 1.0%

**Results:**
- Design Current: 75A
- Min Area (VD): 19.2 mm²
- Required Ampacity: 108A
- **Recommended: 25 mm²**
- Actual Drop: 3.7V (0.57%)
- Status: ✓ SAFE

### Example 3: AC Cable
**Scenario:** 10kW inverter to ACDB, 25m distance

**Inputs:**
- Type: AC Cable
- Voltage: 230V (Single Phase)
- Current: 54.3A (10kW ÷ 230V × 1.25)
- Length: 25m
- Material: Copper

**Results:**
- Design Current: 67.9A
- Min Area (VD): 36.8 mm²
- Required Ampacity: 97.7A
- **Recommended: 50 mm²**
- Actual Drop: 1.7V (0.74%)
- Status: ✓ SAFE

## Best Practices

### 1. Always Use Copper for DC Strings
- Better conductivity
- More reliable in high-temperature conditions
- Required by most standards

### 2. Consider Voltage Drop Limits
- **DC String:** ≤ 1.5% (less critical, lower power)
- **DC Main:** ≤ 1.0% (higher currents)
- **AC:** ≤ 1.0% (grid connection quality)

### 3. Environmental Factors
- **Indian Roof Installations:** Use 45-50°C ambient
- **Ground/Shaded Areas:** Use 40°C ambient
- **Multiple Cable Runs:** Account for grouping derating

### 4. Safety Margins
- Always round up to next standard size
- Don't use calculated minimums directly
- Consider future expansion

### 5. Quality Standards
- **DC Cables:** Must be EN 50618 / IEC 62930 rated
- **AC Cables:** IS 694 or IEC 60502 compliant
- **Always specify:** XLPE 90°C, UV resistant for DC

## API Integration

The calculator can be used programmatically:

```typescript
import { calculateWireSize } from '../engine/WireSizeCalc';

const result = calculateWireSize({
  stringVoltageVoc: 600,
  stringCurrentIsc: 10,
  wireLengthM: 20,
  cableType: 'copper',
  allowableDropPercent: 1.5,
  ambientTempC: 45,
  cablesInConduit: 2,
});

console.log(`Recommended: ${result.recommendedSizeMm2} mm²`);
console.log(`Voltage Drop: ${result.voltageDropPercent}%`);
```

## Troubleshooting

### Issue: "WARNING - Exceeds Voltage Drop Limit"
**Solutions:**
1. Increase cable size (manually select next size up)
2. Reduce cable length (optimize routing)
3. Increase allowable voltage drop limit (if acceptable)
4. Use copper instead of aluminium

### Issue: Very high required ampacity
**Causes:**
1. High ambient temperature → Reduce if possible
2. Many cables in conduit → Separate runs
3. High current → Expected, use larger cable

### Issue: Calculator recommends very large cable
**Likely Causes:**
1. Very long cable runs → Consider repositioning equipment
2. High voltage drop limit set too low → Verify if 1% is necessary
3. Aluminium selected → Switch to copper for better conductivity

## Limitations

1. **Approximate Derating Factors:** Values are typical but may vary by manufacturer
2. **Standard Sizes Only:** Custom sizes not supported
3. **Single Circuit:** Does not account for parallel cable runs
4. **DC Only for String/Main:** AC calculations simplified for single/three phase

## Future Enhancements

- [ ] Parallel cable run calculations
- [ ] Custom cable size support
- [ ] Conduit fill calculations
- [ ] Cost comparison (copper vs aluminium)
- [ ] PDF export of calculations
- [ ] Save calculations to project
- [ ] Batch calculations for multiple cables

## Support

For questions or issues with the Wire Size Calculator:
1. Check this documentation
2. Verify input parameters are correct
3. Ensure standards compliance for your region
4. Contact support with calculation details

---

**Last Updated:** June 2026
**Version:** 1.0.0
**Maintained By:** SLAR CRM Team
