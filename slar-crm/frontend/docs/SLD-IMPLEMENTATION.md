# Single Line Diagram (SLD) Implementation Guide

## Overview

The SLD (Single Line Diagram) generator creates standards-compliant electrical diagrams for solar PV systems, adhering to:

- **CEA (Technical Standards) Regulations 2013** - Central Electricity Authority of India
- **IEC 62446** - Photovoltaic (PV) systems - Requirements for testing, documentation and maintenance
- **IS 732** - Code for electric cables and wires
- **IS 3043** - Code of practice for earthing
- **IEC 60364-7-712** - Electrical installations of buildings - Part 7-712: Solar photovoltaic (PV) systems

## Architecture

### 1. **SLD Calculator** (`utils/sld-calculator.ts`)

Core calculation engine that determines:

#### String Configuration
- **Panels per String**: Calculated based on:
  - Panel Voc at minimum temperature (for cold temperature scenarios)
  - Panel Vmpp at maximum temperature (for hot temperature scenarios)
  - Inverter maximum input voltage limit
  - Inverter MPPT voltage range

- **Strings in Parallel**: Determined by:
  - Total panel count
  - Panels per string calculation
  - String current vs MPPT current capacity

- **MPPT Assignments**: Distributes strings across available MPPT trackers

#### Protection Devices
Automatically calculates ratings for:
- **DC String Fuses/MCBs**: 156% of Isc per IEC 60269-6
- **DC Main MCB/MCCB**: Based on total DC current with safety margin
- **DC Isolator**: Load-break switch before inverter
- **DC SPD**: Type II surge protection (15kA Iimp)
- **AC MCB**: Output protection with appropriate curve
- **AC SPD**: Grid-side surge protection
- **RCCB**: Earth leakage protection (300mA)

#### Cable Sizing
Calculates cable specifications per IS 694:
- **DC Cables**: 
  - String cables: 125% of Isc
  - Main DC: 125% of total current
  - UV-resistant, 1.8kV rated (EN 50618)
  
- **AC Cables**:
  - Single phase: Based on 230V
  - Three phase: Based on 400V, √3 calculation
  - IS 694 compliant, 1100V rating

#### Earthing System
- Earth pit count based on system size
- Resistance requirement: < 5Ω
- Conductor sizing per IS 732
- Lightning protection recommendation

### 2. **SLD Diagram Component** (`components/solar-designer/SLDDiagram.tsx`)

SVG-based visual diagram generator featuring:

#### Electrical Symbols (IEC 60617 compliant)
- Solar panel arrays
- Fuses and MCBs
- Isolator switches
- SPD devices
- Inverter representation
- Energy meter
- Earth/ground symbols

#### Diagram Sections
1. **Solar Array**: Shows string configuration with panel symbols
2. **DC Combiner Box**: Bus bars and protection (if required)
3. **DC Protection**: Main breakers and isolators
4. **Inverter**: With DC→AC conversion indication
5. **AC Distribution Board (ACDB)**: AC-side protection
6. **Energy Meter**: Bi-directional metering
7. **Grid Connection**: Single/three phase connection

#### Visual Features
- Color coding: Red (DC+), Black (DC-), Red (AC), Green (Earth)
- Cable specifications boxes
- Legend with standard symbols
- Technical notes section
- Protection device table
- Standards compliance box
- Earthing system details

### 3. **SLD Viewer Modal** (`components/solar-designer/SLDViewer.tsx`)

Interactive viewer with multiple tabs:

#### Tab 1: SLD Diagram
- Zoomable view (50% - 150%)
- Print functionality
- Download as SVG (vector format)
- Download as PNG (high-res raster)

#### Tab 2: String Configuration
- System overview table
- String parameter details
- MPPT assignment breakdown

#### Tab 3: Cables & Protection
- DC cable specifications
- AC cable specifications
- Protection device list with ratings
- Earthing system details

#### Tab 4: Technical Notes
- Design standards and compliance
- Installation requirements
- Safety guidelines
- Inspection checklist

## Usage

### In Solar Designer

```typescript
import { generateSLDConfiguration } from '../../utils/sld-calculator';
import SLDViewer from '../../components/solar-designer/SLDViewer';

// Generate SLD configuration
const sldConfig = generateSLDConfiguration(
  systemKw,        // System capacity in kWp
  panelCount,      // Total number of panels
  panelSpecs,      // Panel electrical specifications
  inverterSpecs    // Inverter specifications
);

// Display in modal
<SLDViewer
  visible={isOpen}
  onClose={handleClose}
  config={sldConfig}
  projectName="Customer Name - Location"
/>
```

### Standalone Usage

```typescript
// Calculate string configuration only
const stringConfig = calculateStringConfiguration(
  panelCount,
  panelSpecs,
  inverterSpecs,
  minTemp,  // Optional: minimum ambient temperature
  maxTemp   // Optional: maximum ambient temperature
);

// Calculate protection devices
const protectionDevices = calculateProtectionDevices(
  stringConfig,
  inverterSpecs
);

// Calculate cable sizes
const dcCables = calculateDCCables(stringConfig);
const acCables = calculateACCables(inverterSpecs, distance);
```

## Calculation Logic

### String Sizing Algorithm

1. **Temperature-Corrected Voltages**
   ```
   Voc_cold = Voc_STC + (TempCoeff × (T_min - 25))
   Vmpp_hot = Vmpp_STC + (TempCoeff × (T_max - 25))
   ```

2. **Maximum Panels per String** (Voc constraint)
   ```
   Max_panels = floor(V_inv_max × 0.95 / Voc_cold)
   ```

3. **Minimum Panels per String** (MPPT range)
   ```
   Min_panels = ceil(V_mppt_min / Vmpp_hot)
   ```

4. **Optimal Configuration**
   ```
   Optimal_panels = floor(V_mppt_max × 0.85 / Vmpp_STC)
   Final_panels = constrain(Optimal, Min, Max)
   ```

### Protection Device Sizing

#### Fuses (per IEC 60269-6)
```
I_fuse = ceil(Isc × 1.56 × 1.2)
```
Where:
- 1.56 = Panel tolerance factor
- 1.2 = Safety margin

#### MCB/MCCB Selection
```
I_mcb = ceil(I_continuous × 1.25 / step) × step
```
Where step = 5A for < 63A, 10A for ≥ 63A

#### Cable Sizing (per IS 694)
```
I_cable = I_max × 1.25 (DC)
I_cable = I_rated × 1.25 (AC)
```

With voltage drop verification:
```
V_drop = (2 × Length × Current × ρ) / (Area × Voltage)
Target: < 1.5% DC, < 1% AC
```

## Standards Compliance Checklist

### Design Phase
- [x] String voltage within inverter MPPT range
- [x] Voc below inverter maximum input voltage (with temperature margin)
- [x] String current within MPPT current capacity
- [x] DC cable rated for 1.25 × Isc minimum
- [x] AC cable rated for 1.25 × rated current
- [x] Protection devices sized per IEC standards
- [x] Voltage drop < 3% DC, < 1% AC

### Installation Phase (per CEA 2013)
- [ ] All electrical work by licensed electrician
- [ ] Module frames earthed (< 5Ω resistance)
- [ ] Inverter body earthed
- [ ] DC cable color coding: Red (+ve), Black (-ve)
- [ ] Junction boxes IP65 rated minimum
- [ ] Proper cable management and labeling
- [ ] Lightning protection (if required)
- [ ] Clearance for maintenance (min 1m around array)

### Testing & Commissioning
- [ ] Earth resistance testing (< 5Ω)
- [ ] Insulation resistance testing (>1MΩ)
- [ ] Polarity verification
- [ ] String voltage measurement
- [ ] String current measurement
- [ ] AC output verification
- [ ] Protection device functionality test
- [ ] Grid synchronization test

### Documentation
- [ ] Single Line Diagram
- [ ] Layout drawings
- [ ] Equipment datasheets
- [ ] Cable schedule
- [ ] Test reports
- [ ] Commissioning certificate
- [ ] O&M manual
- [ ] Net metering agreement

## Safety Considerations

### DC Side Hazards
- High DC voltages persist even after AC disconnect
- String voltages can exceed 1000V
- Arc flash risk during disconnection under load
- **Solution**: Use load-break rated DC isolators, proper lockout/tagout procedures

### AC Side Hazards
- Grid voltage always present unless isolated
- Backfeed from solar array possible
- **Solution**: Proper interlocking, clear labeling, RCCB protection

### Lightning Protection
- Required for systems > 10 kWp or exposed locations
- Proper grounding of all metallic parts
- SPD devices on both DC and AC sides
- **Solution**: Follow IS 2309 lightning protection code

## Export Options

### SVG Export
- Vector format, infinite scaling
- Ideal for further editing in CAD software
- Smaller file size
- Usage: Engineering documentation

### PNG Export
- High-resolution raster (2400×2800px)
- Ideal for presentations and reports
- No editing required
- Usage: Proposal documents, presentations

### Print
- Direct browser print
- Auto-formatted for A3/A4 paper
- Usage: Site installation reference

## Future Enhancements

### Planned Features
1. **Enhanced Layouts**
   - Multiple roof sections in single SLD
   - Battery storage integration
   - Hybrid system configurations
   - Generator backup integration

2. **Advanced Calculations**
   - Shading impact on string design
   - Module mismatch analysis
   - Temperature derating calculations
   - String optimizer integration

3. **Export Formats**
   - DXF/DWG for AutoCAD
   - PDF with embedded specifications
   - IFC format for BIM integration

4. **Compliance Tools**
   - Automated standards checker
   - CEA approval document generator
   - Net metering application forms
   - Subsidy calculation worksheets

5. **Integration**
   - Direct export to proposal PDF
   - Save configurations per lead
   - Version control for revisions
   - Approval workflow

## Troubleshooting

### Issue: "String voltage exceeds inverter limit"
**Cause**: Too many panels in series
**Solution**: Reduce panels per string, check temperature coefficients

### Issue: "String current too high for MPPT"
**Cause**: Too many strings on one MPPT
**Solution**: Redistribute strings across MPPTs, upgrade inverter

### Issue: "Cannot meet MPPT voltage range"
**Cause**: Panel voltage incompatible with inverter
**Solution**: Change panel model or inverter model

### Issue: "Cable size too large"
**Cause**: Long cable runs or high current
**Solution**: Reduce distance, increase voltage (more panels/string), split into multiple runs

## References

1. **CEA (Technical Standards) Regulations 2013**
   - Grid connectivity requirements
   - Safety standards
   - Metering specifications

2. **IEC 62446** 
   - System documentation requirements
   - Test procedures
   - Maintenance guidelines

3. **IS 732** - Cable color codes and sizing
4. **IS 3043** - Earthing practices
5. **IEC 60364-7-712** - PV system electrical design
6. **IEC 60269-6** - PV fuse requirements
7. **IS 2309** - Lightning protection code

## Support

For technical questions or issues:
- Review calculation logic in `sld-calculator.ts`
- Check SVG rendering in browser console
- Verify input parameters (especially temperature coefficients)
- Ensure all electrical specifications are accurate

## License

This implementation is part of the SLAR CRM system and follows the project's licensing terms.
