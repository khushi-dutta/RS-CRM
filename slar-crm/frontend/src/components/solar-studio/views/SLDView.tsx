// =============================================================================
// SLD View — Professional Detailed Single-Line Diagram (SVG)
// Matches Arka360 level of detail
// =============================================================================

import { useMemo } from 'react';
import { useDesignStore, MODULE_DATABASE, INVERTER_DATABASE } from '../store/designStore';

// Calculate protection devices per standards
function calculateProtectionDevices(stringVoc: number, stringIsc: number, totalStrings: number, inverterKw: number, phase?: string) {
  const stringFuse = Math.ceil(stringIsc * 1.56 * 1.2); // 156% of Isc per IEC 60269-6
  const dcMainMcb = Math.ceil(stringIsc * totalStrings * 1.25 / 10) * 10; // Round to 10A
  const dcIsolator = Math.ceil(inverterKw * 1.5 / 10) * 10;
  const acMcb = (phase && phase.includes('Three'))
    ? Math.ceil((inverterKw * 1000 * 1.25) / (400 * Math.sqrt(3)) / 5) * 5
    : Math.ceil((inverterKw * 1000 * 1.25) / 230 / 5) * 5;
  
  return { stringFuse, dcMainMcb, dcIsolator, acMcb };
}

export default function SLDView() {
  const store = useDesignStore();

  const diagram = useMemo(() => {
    const inverters = store.inverters;
    if (inverters.length === 0) return null;

    const elements: JSX.Element[] = [];
    let currentY = 200;

    inverters.forEach((inv, invIdx) => {
      const invSpec = INVERTER_DATABASE.find(s => s.id === inv.inverterSpecId);
      if (!invSpec) return;

      // Safety check for strings
      const totalStrings = inv.strings.length;
      if (totalStrings === 0) return;

      // Get module spec
      let modSpec = MODULE_DATABASE.find(m => m.id === store.projectConfig?.defaultModuleId) || MODULE_DATABASE[0];
      for (const sa of store.subArrays) {
        const foundMod = sa.modules.find(m => inv.strings[0]?.moduleIds.includes(m.id));
        if (foundMod) {
          modSpec = MODULE_DATABASE.find(ms => ms.id === sa.moduleSpecId) || modSpec;
          break;
        }
      }

      const modulesPerString = inv.strings[0]?.moduleIds.length || 0;
      const stringVoc = modSpec.voc * modulesPerString;
      const stringVmpp = modSpec.vmpp * modulesPerString;
      const stringIsc = modSpec.isc;
      const stringImpp = modSpec.impp;
      
      const protection = calculateProtectionDevices(stringVoc, stringIsc, totalStrings, invSpec.capacityKw, invSpec.phaseType);

      const arrayHeight = Math.max(350, Math.ceil(totalStrings / 4) * 220 + 120);

      // ===== SOLAR ARRAY SECTION (DETAILED) =====
      elements.push(
        <g key={`array-${invIdx}`} transform={`translate(80, ${currentY})`}>
          {/* Array box with dashed border */}
          <rect x="0" y="0" width="850" height={arrayHeight}
            fill="#fef3c7" stroke="#f59e0b" strokeWidth="3" rx="8" strokeDasharray="10,5" />
          <text x="15" y="25" fontSize="18" fontWeight="bold" fill="#1e40af">
            SOLAR PV ARRAY {invIdx > 0 ? invIdx + 1 : ''}
          </text>

          {/* Draw ALL strings with ALL individual panels */}
          {inv.strings.map((str, strIdx) => {
            const x = 50 + (strIdx % 4) * 190;
            const yOffset = Math.floor(strIdx / 4) * 220 + 60;
            const modCount = str.moduleIds.length;

            return (
              <g key={`string-${str.id}`}>
                {/* String label */}
                <text x={x} y={yOffset - 8} fontSize="11" fontWeight="bold" fill="#0369a1">
                  String {strIdx + 1}
                </text>

                {/* Draw individual panels in series */}
                {Array.from({ length: Math.min(modCount, 10) }).map((_, panelIdx) => {
                  const panelY = yOffset + panelIdx * 16;
                  return (
                    <g key={`panel-${panelIdx}`}>
                      {/* Individual panel symbol */}
                      <rect x={x - 12} y={panelY} width="24" height="14"
                        fill="none" stroke="#333" strokeWidth="1.8" rx="1" />
                      <line x1={x - 12} y1={panelY + 4} x2={x + 12} y2={panelY + 4}
                        stroke="#333" strokeWidth="1" />
                      <line x1={x - 12} y1={panelY + 9} x2={x + 12} y2={panelY + 9}
                        stroke="#333" strokeWidth="1" />
                      {/* Sun symbol */}
                      <circle cx={x} cy={panelY - 4} r="2.5" fill="#fbbf24" stroke="#f59e0b" strokeWidth="1" />
                      <line x1={x - 3} y1={panelY - 7} x2={x + 3} y2={panelY - 7} stroke="#f59e0b" strokeWidth="1.2" />

                      {/* Connection line between panels */}
                      {panelIdx < Math.min(modCount, 10) - 1 && (
                        <line
                          x1={x} y1={panelY + 14} x2={x} y2={panelY + 16}
                          stroke="#dc2626" strokeWidth="2.5" />
                      )}

                      {/* Panel number label (every 5th) */}
                      {panelIdx % 5 === 0 && (
                        <text x={x + 18} y={panelY + 8} fontSize="7" fill="#666">
                          P{panelIdx + 1}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* More panels indicator */}
                {modCount > 10 && (
                  <>
                    <circle cx={x} cy={yOffset + 168} r="2" fill="#333" />
                    <circle cx={x} cy={yOffset + 174} r="2" fill="#333" />
                    <circle cx={x} cy={yOffset + 180} r="2" fill="#333" />
                    <text x={x} y={yOffset + 195} fontSize="6" fill="#666" textAnchor="middle">
                      +{modCount - 10} more
                    </text>
                  </>
                )}

                {/* Terminal markers */}
                <text x={x - 25} y={yOffset + 8} fontSize="8" fill="#dc2626" fontWeight="bold">+</text>
                <text x={x - 25} y={yOffset + Math.min(modCount, 10) * 16 - 2} fontSize="8" fill="#333" fontWeight="bold">−</text>

                {/* DC cables from string */}
                <line
                  x1={x} y1={yOffset + Math.min(modCount, 10) * 16 + 5}
                  x2={x} y2={yOffset + Math.min(modCount, 10) * 16 + 30}
                  stroke="#dc2626" strokeWidth="3" />
                <line
                  x1={x + 8} y1={yOffset + Math.min(modCount, 10) * 16 + 5}
                  x2={x + 8} y2={yOffset + Math.min(modCount, 10) * 16 + 30}
                  stroke="#333" strokeWidth="3" />

                {/* String fuse */}
                <rect
                  x={x - 7} y={yOffset + Math.min(modCount, 10) * 16 + 35}
                  width="14" height="22" fill="white" stroke="#333" strokeWidth="1.8" rx="2" />
                <line
                  x1={x - 4} y1={yOffset + Math.min(modCount, 10) * 16 + 38}
                  x2={x + 4} y2={yOffset + Math.min(modCount, 10) * 16 + 54}
                  stroke="#ef4444" strokeWidth="2" />
                <text
                  x={x + 16} y={yOffset + Math.min(modCount, 10) * 16 + 48}
                  fontSize="7" fill="#333">{protection.stringFuse}A</text>
                <text
                  x={x + 16} y={yOffset + Math.min(modCount, 10) * 16 + 57}
                  fontSize="5" fill="#666">DC Fuse</text>

                {/* String specification box */}
                <rect
                  x={x + 30} y={yOffset + 12} width="110" height="62"
                  fill="rgba(255,255,255,0.95)" stroke="#0ea5e9" strokeWidth="1.5" rx="4" />
                <text x={x + 85} y={yOffset + 25} fontSize="8" fill="#333" textAnchor="middle" fontWeight="bold">
                  String {strIdx + 1} Specs
                </text>
                <text x={x + 36} y={yOffset + 38} fontSize="7" fill="#555">
                  Panels: {modCount} × {modSpec.wattage}W
                </text>
                <text x={x + 36} y={yOffset + 48} fontSize="7" fill="#555">
                  Voc: {stringVoc.toFixed(1)}V
                </text>
                <text x={x + 36} y={yOffset + 58} fontSize="7" fill="#555">
                  Vmpp: {stringVmpp.toFixed(1)}V
                </text>
                <text x={x + 36} y={yOffset + 68} fontSize="7" fill="#555">
                  Isc: {stringIsc.toFixed(1)}A • Impp: {stringImpp.toFixed(1)}A
                </text>

                {/* Cable label */}
                <text
                  x={x + 18} y={yOffset + Math.min(modCount, 10) * 16 + 25}
                  fontSize="6" fill="#666">{str.wireSize || '4'}mm²</text>
              </g>
            );
          })}

          {/* Array summary box */}
          <rect x="690" y="25" width="145" height="140"
            fill="rgba(30,64,175,0.06)" stroke="#1e40af" strokeWidth="2" rx="5" />
          <text x="762" y="48" fontSize="12" fontWeight="bold" fill="#1e40af" textAnchor="middle">
            ARRAY SUMMARY
          </text>
          <line x1="700" y1="52" x2="825" y2="52" stroke="#1e40af" strokeWidth="1" />
          <text x="700" y="68" fontSize="8" fill="#333">
            Total Modules: {totalStrings * modulesPerString}
          </text>
          <text x="700" y="82" fontSize="8" fill="#333">
            Module Power: {modSpec.wattage}W
          </text>
          <text x="700" y="96" fontSize="8" fill="#333">
            Array Power: {((modSpec.wattage * totalStrings * modulesPerString) / 1000).toFixed(2)}kWp
          </text>
          <text x="700" y="114" fontSize="8" fontWeight="bold" fill="#333">
            Configuration:
          </text>
          <text x="700" y="128" fontSize="8" fill="#555">
            {modulesPerString}S × {totalStrings}P
          </text>
          <text x="700" y="142" fontSize="7" fill="#666">
            ({modulesPerString} modules in series,
          </text>
          <text x="700" y="154" fontSize="7" fill="#666">
            {totalStrings} strings in parallel)
          </text>
        </g>
      );

      currentY += arrayHeight + 50;

      // ===== DC COMBINER BOX (DETAILED) =====
      if (totalStrings > 1) {
        elements.push(
          <g key={`combiner-${invIdx}`} transform={`translate(480, ${currentY})`}>
            {/* Main combiner box */}
            <rect x="-200" y="-70" width="400" height="140"
              fill="#dbeafe" stroke="#0369a1" strokeWidth="3" rx="8" />
            <text x="0" y="-48" textAnchor="middle" fontSize="15" fontWeight="bold" fill="#0369a1">
              DC COMBINER BOX (DCDB)
            </text>

            {/* Positive bus bar */}
            <rect x="-170" y="-25" width="340" height="18"
              fill="#fecaca" stroke="#dc2626" strokeWidth="2" rx="3" />
            <text x="0" y="-11" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#991b1b">
              POSITIVE BUS BAR (+)
            </text>

            {/* Negative bus bar */}
            <rect x="-170" y="15" width="340" height="18"
              fill="#d1d5db" stroke="#374151" strokeWidth="2" rx="3" />
            <text x="0" y="29" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#1f2937">
              NEGATIVE BUS BAR (−)
            </text>

            {/* String connections to bus bars */}
            {Array.from({ length: Math.min(totalStrings, 8) }).map((_, idx) => {
              const xPos = -150 + idx * 40;
              return (
                <g key={`busbar-conn-${idx}`}>
                  {/* Positive connection */}
                  <line x1={xPos} y1="-40" x2={xPos} y2="-25" stroke="#dc2626" strokeWidth="2.5" />
                  <circle cx={xPos} cy="-25" r="3.5" fill="#dc2626" />
                  <text x={xPos} y="-45" fontSize="7" fill="#666" textAnchor="middle">S{idx + 1}</text>

                  {/* Negative connection */}
                  <line x1={xPos} y1="33" x2={xPos} y2="48" stroke="#374151" strokeWidth="2.5" />
                  <circle cx={xPos} cy="33" r="3.5" fill="#374151" />
                </g>
              );
            })}

            {/* Main output cables */}
            <line x1="180" y1="-16" x2="220" y2="-16" stroke="#dc2626" strokeWidth="5" />
            <text x="225" y="-11" fontSize="9" fill="#dc2626" fontWeight="bold">+ Main DC</text>

            <line x1="180" y1="24" x2="220" y2="24" stroke="#374151" strokeWidth="5" />
            <text x="225" y="29" fontSize="9" fill="#374151" fontWeight="bold">− Main DC</text>

            {/* DC SPD */}
            <g transform="translate(-90, 5)">
              <rect x="-10" y="-15" width="20" height="28" fill="white" stroke="#333" strokeWidth="1.8" />
              <path d="M -6,-8 L -2,0 L 2,-8 L 6,0" stroke="#f59e0b" strokeWidth="2" fill="none" />
              <text x="15" y="2" fontSize="7" fill="#333">DC SPD</text>
              <text x="15" y="11" fontSize="6" fill="#666">Type II</text>
              <line x1="0" y1="15" x2="0" y2="28" stroke="#16a34a" strokeWidth="2" />
              {/* Earth symbol */}
              <line x1="-8" y1="28" x2="8" y2="28" stroke="#16a34a" strokeWidth="2.5" />
              <line x1="-5" y1="31" x2="5" y2="31" stroke="#16a34a" strokeWidth="2" />
              <line x1="-3" y1="34" x2="3" y2="34" stroke="#16a34a" strokeWidth="1.5" />
            </g>

            {/* DC Main MCB */}
            <g transform="translate(90, 5)">
              <rect x="-12" y="-16" width="24" height="32" fill="white" stroke="#333" strokeWidth="1.8" rx="2" />
              <circle cx="0" cy="-6" r="4" fill="none" stroke="#333" strokeWidth="1.5" />
              <circle cx="0" cy="6" r="4" fill="none" stroke="#333" strokeWidth="1.5" />
              <text x="16" y="2" fontSize="7" fill="#333">DC MCB</text>
              <text x="16" y="11" fontSize="6" fill="#666">{protection.dcMainMcb}A</text>
            </g>

            {/* Earth connection */}
            <line x1="0" y1="60" x2="0" y2="72" stroke="#16a34a" strokeWidth="2.5" />
            <line x1="-10" y1="72" x2="10" y2="72" stroke="#16a34a" strokeWidth="3" />
            <line x1="-7" y1="76" x2="7" y2="76" stroke="#16a34a" strokeWidth="2.5" />
            <line x1="-4" y1="80" x2="4" y2="80" stroke="#16a34a" strokeWidth="2" />
            <text x="0" y="95" fontSize="9" fill="#166534" fontWeight="bold" textAnchor="middle">Earthing</text>

            {/* Cable specifications */}
            <rect x="-195" y="-88" width="130" height="50"
              fill="#fef3c7" stroke="#f59e0b" strokeWidth="1.5" rx="3" />
            <text x="-190" y="-74" fontSize="8" fontWeight="bold" fill="#333">Input Cables:</text>
            <text x="-190" y="-62" fontSize="7" fill="#555">
              {totalStrings} × 4mm² DC
            </text>
            <text x="-190" y="-50" fontSize="7" fill="#555">
              {stringIsc.toFixed(1)}A per string
            </text>

            <rect x="65" y="-88" width="130" height="50"
              fill="#fef3c7" stroke="#f59e0b" strokeWidth="1.5" rx="3" />
            <text x="70" y="-74" fontSize="8" fontWeight="bold" fill="#333">Output Cables:</text>
            <text x="70" y="-62" fontSize="7" fill="#555">
              10mm² DC cable
            </text>
            <text x="70" y="-50" fontSize="7" fill="#555">
              {(stringIsc * totalStrings).toFixed(1)}A total
            </text>
          </g>
        );
        currentY += 180;
      }

      // ===== DC ISOLATOR (DETAILED) =====
      elements.push(
        <g key={`isolator-${invIdx}`} transform={`translate(480, ${currentY})`}>
          <rect x="-60" y="0" width="120" height="65"
            fill="rgba(251,191,36,0.15)" stroke="#f59e0b" strokeWidth="2.5" rx="5" />
          <text x="0" y="16" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#92400e">
            DC ISOLATOR
          </text>

          {/* Isolator symbol */}
          <circle cx="0" cy="30" r="7" fill="none" stroke="#333" strokeWidth="2" />
          <circle cx="0" cy="46" r="7" fill="none" stroke="#333" strokeWidth="2" />
          <line x1="0" y1="23" x2="9" y2="42" stroke="#333" strokeWidth="2.5" />

          <text x="0" y="70" textAnchor="middle" fontSize="7" fill="#666">
            {protection.dcIsolator}A DC • 1000V
          </text>
          <text x="0" y="80" textAnchor="middle" fontSize="6" fill="#666">
            Load Break Switch
          </text>

          {/* Voltage/Current indicators */}
          <rect x="-85" y="15" width="22" height="35"
            fill="rgba(220,38,38,0.1)" stroke="#dc2626" strokeWidth="1" rx="2" />
          <text x="-74" y="26" fontSize="7" fill="#dc2626" textAnchor="middle" fontWeight="bold">+</text>
          <text x="-74" y="35" fontSize="6" fill="#666" textAnchor="middle">
            {stringVmpp.toFixed(0)}V
          </text>
          <text x="-74" y="46" fontSize="6" fill="#666" textAnchor="middle">
            {(stringImpp * totalStrings).toFixed(1)}A
          </text>
        </g>
      );
      currentY += 110;

      // ===== INVERTER (DETAILED) =====
      elements.push(
        <g key={`inverter-${invIdx}`} transform={`translate(480, ${currentY})`}>
          <defs>
            <linearGradient id={`invGrad-${invIdx}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#e0f2fe" />
              <stop offset="100%" stopColor="#bae6fd" />
            </linearGradient>
          </defs>

          {/* Large inverter box */}
          <rect x="-160" y="-75" width="320" height="150"
            fill={`url(#invGrad-${invIdx})`} stroke="#0ea5e9" strokeWidth="4" rx="10" />

          <text x="0" y="-52" textAnchor="middle" fontSize="18" fontWeight="bold" fill="#0369a1">
            INVERTER
          </text>
          <text x="0" y="-32" textAnchor="middle" fontSize="13" fill="#0c4a6e">
            {invSpec.brand} {invSpec.model}
          </text>
          <text x="0" y="-15" textAnchor="middle" fontSize="11" fill="#075985">
            {invSpec.capacityKw} kW • {invSpec.phaseType || 'Single Phase'}
          </text>
          <text x="0" y="-3" textAnchor="middle" fontSize="9" fill="#075985">
            {invSpec.mpptCount} MPPT Tracker{invSpec.mpptCount > 1 ? 's' : ''}
          </text>

          {/* DC Input section */}
          <rect x="-145" y="5" width="130" height="55"
            fill="rgba(220,38,38,0.12)" stroke="#dc2626" strokeWidth="2" rx="5" />
          <text x="-80" y="20" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#991b1b">
            DC INPUT
          </text>

          {/* MPPT indicators */}
          {inv.strings.slice(0, invSpec.mpptCount).reduce((acc, str) => {
            if (!acc.find(m => m.mpptIndex === str.mpptIndex)) {
              acc.push(str);
            }
            return acc;
          }, [] as typeof inv.strings).map((str, idx) => {
            const yPos = 32 + idx * 10;
            const stringsOnMppt = inv.strings.filter(s => s.mpptIndex === str.mpptIndex).length;
            return (
              <g key={`mppt-indicator-${idx}`}>
                <circle cx="-132" cy={yPos} r="3" fill="#16a34a" />
                <text x="-124" y={yPos + 3} fontSize="7" fill="#333">
                  MPPT{str.mpptIndex + 1}: {stringsOnMppt}S ({(stringImpp * stringsOnMppt).toFixed(1)}A)
                </text>
              </g>
            );
          })}

          {/* AC Output section */}
          <rect x="15" y="5" width="130" height="55"
            fill="rgba(34,197,94,0.12)" stroke="#16a34a" strokeWidth="2" rx="5" />
          <text x="80" y="20" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#166534">
            AC OUTPUT
          </text>
          <text x="80" y="33" textAnchor="middle" fontSize="9" fill="#333">
            {invSpec.phaseType?.includes('Three') ? '400V / 50Hz' : '230V / 50Hz'}
          </text>
          <text x="80" y="45" textAnchor="middle" fontSize="9" fill="#333">
            {invSpec.capacityKw} kW
          </text>
          <text x="80" y="56" textAnchor="middle" fontSize="7" fill="#666">
            η ≈ {((invSpec.efficiency || 0.98) * 100).toFixed(1)}%
          </text>

          {/* Conversion arrow */}
          <defs>
            <marker id={`arrow-${invIdx}`} markerWidth="10" markerHeight="10" refX="9" refY="3" orient="auto">
              <polygon points="0 0, 10 3, 0 6" fill="#0369a1" />
            </marker>
          </defs>
          <path d="M -10 32 L 10 32" stroke="#0369a1" strokeWidth="3" markerEnd={`url(#arrow-${invIdx})`} />
          <text x="0" y="26" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#0369a1">
            DC → AC
          </text>

          {/* Monitoring indicator */}
          <circle cx="-145" cy="-62" r="5" fill="#10b981" />
          <text x="-135" y="-58" fontSize="7" fill="#059669">Wi-Fi/4G</text>
        </g>
      );
      currentY += 170;

      // ===== ACDB (AC DISTRIBUTION BOARD) - DETAILED =====
      elements.push(
        <g key={`acdb-${invIdx}`} transform={`translate(480, ${currentY})`}>
          <rect x="-220" y="0" width="440" height="200"
            fill="#dbeafe" stroke="#0369a1" strokeWidth="3" rx="10" />
          <text x="0" y="24" textAnchor="middle" fontSize="16" fontWeight="bold" fill="#0369a1">
            AC DISTRIBUTION BOARD (ACDB)
          </text>

          {/* AC MCB */}
          <g transform="translate(-130, 50)">
            <rect x="-28" y="-8" width="56" height="75"
              fill="white" stroke="#0ea5e9" strokeWidth="2" rx="4" />
            <rect x="-11" y="5" width="22" height="36"
              fill="white" stroke="#333" strokeWidth="1.8" rx="2" />
            <circle cx="0" cy="15" r="4.5" fill="none" stroke="#333" strokeWidth="1.5" />
            <circle cx="0" cy="31" r="4.5" fill="none" stroke="#333" strokeWidth="1.5" />
            <text x="0" y="-2" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#333">AC MCB</text>
            <text x="0" y="54" textAnchor="middle" fontSize="8" fill="#333">{protection.acMcb}A</text>
            <text x="0" y="64" textAnchor="middle" fontSize="7" fill="#666">
              {invSpec.phaseType?.includes('Three') ? '4P' : '2P'} • C-Curve
            </text>
          </g>

          {/* AC SPD */}
          <g transform="translate(0, 50)">
            <rect x="-28" y="-8" width="56" height="75"
              fill="white" stroke="#f59e0b" strokeWidth="2" rx="4" />
            <rect x="-10" y="5" width="20" height="30"
              fill="white" stroke="#333" strokeWidth="1.8" />
            <path d="M -6,12 L -2,20 L 2,12 L 6,20" stroke="#f59e0b" strokeWidth="2" fill="none" />
            <text x="0" y="-2" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#333">AC SPD</text>
            <text x="0" y="51" textAnchor="middle" fontSize="8" fill="#333">Type II</text>
            <text x="0" y="64" textAnchor="middle" fontSize="7" fill="#666">15kA</text>
            <line x1="0" y1="67" x2="0" y2="80" stroke="#16a34a" strokeWidth="2" />
            {/* Earth symbol */}
            <line x1="-7" y1="80" x2="7" y2="80" stroke="#16a34a" strokeWidth="2.5" />
            <line x1="-5" y1="83" x2="5" y2="83" stroke="#16a34a" strokeWidth="2" />
          </g>

          {/* RCCB */}
          <g transform="translate(130, 50)">
            <rect x="-28" y="-8" width="56" height="75"
              fill="white" stroke="#8b5cf6" strokeWidth="2" rx="4" />
            <rect x="-11" y="5" width="22" height="36"
              fill="white" stroke="#333" strokeWidth="1.8" rx="2" />
            <circle cx="0" cy="15" r="4.5" fill="none" stroke="#333" strokeWidth="1.5" />
            <circle cx="0" cy="31" r="4.5" fill="none" stroke="#333" strokeWidth="1.5" />
            <text x="0" y="-2" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#333">RCCB</text>
            <text x="0" y="54" textAnchor="middle" fontSize="8" fill="#333">{protection.acMcb}A</text>
            <text x="0" y="64" textAnchor="middle" fontSize="7" fill="#666">300mA</text>
          </g>

          {/* AC Bus bar */}
          <rect x="-200" y="140" width="400" height="16"
            fill="#fecaca" stroke="#dc2626" strokeWidth="2" rx="3" />
          <text x="0" y="152" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#991b1b">
            AC BUS BAR
          </text>

          {/* Connections to bus bar */}
          <line x1="-130" y1="117" x2="-130" y2="140" stroke="#ef4444" strokeWidth="3" />
          <circle cx="-130" cy="140" r="4" fill="#dc2626" />

          <line x1="0" y1="117" x2="0" y2="140" stroke="#ef4444" strokeWidth="3" />
          <circle cx="0" cy="140" r="4" fill="#dc2626" />

          <line x1="130" y1="117" x2="130" y2="140" stroke="#ef4444" strokeWidth="3" />
          <circle cx="130" cy="140" r="4" fill="#dc2626" />

          {/* Output from bus bar */}
          <line x1="0" y1="156" x2="0" y2="185" stroke="#ef4444" strokeWidth="5" />
          {invSpec.phaseType?.includes('Three') && (
            <>
              <line x1="15" y1="156" x2="15" y2="185" stroke="#ef4444" strokeWidth="5" />
              <line x1="30" y1="156" x2="30" y2="185" stroke="#ef4444" strokeWidth="5" />
              <line x1="-15" y1="156" x2="-15" y2="185" stroke="#3b82f6" strokeWidth="5" />
            </>
          )}

          {/* Earth bar */}
          <rect x="-200" y="168" width="400" height="10"
            fill="#86efac" stroke="#16a34a" strokeWidth="1.5" rx="2" />
          <text x="-190" y="182" fontSize="8" fill="#166534">⏚ EARTH BAR</text>

          {/* Cable spec */}
          <rect x="-215" y="165" width="110" height="32"
            fill="#fee2e2" stroke="#ef4444" strokeWidth="1.5" rx="3" />
          <text x="-210" y="178" fontSize="7" fontWeight="bold" fill="#333">AC Cable:</text>
          <text x="-210" y="188" fontSize="6" fill="#555">
            {invSpec.phaseType?.includes('Three') ? '4-Core' : '3-Core'} • 10mm²
          </text>
          <text x="-210" y="195" fontSize="6" fill="#555">{protection.acMcb}A rated</text>
        </g>
      );
      currentY += 240;

      // ===== ENERGY METER (DETAILED) =====
      elements.push(
        <g key={`meter-${invIdx}`} transform={`translate(480, ${currentY})`}>
          <rect x="-90" y="-20" width="180" height="120"
            fill="#f0fdf4" stroke="#16a34a" strokeWidth="3" rx="8" />

          <text x="0" y="-4" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#166534">
            BI-DIRECTIONAL METER
          </text>

          {/* Meter symbol */}
          <circle cx="0" cy="30" r="32" fill="white" stroke="#166534" strokeWidth="3" />
          <text x="0" y="20" textAnchor="middle" fontSize="12" fontWeight="bold" fill="#166534">kWh</text>
          <path d="M -14,33 L -7,42 L 14,22" stroke="#166534" strokeWidth="2.5" fill="none" />

          {/* Digital display */}
          <rect x="-24" y="42" width="48" height="14"
            fill="#1f2937" stroke="#374151" strokeWidth="1" rx="2" />
          <text x="0" y="53" textAnchor="middle" fontSize="9" fill="#10b981" fontFamily="monospace">
            00000.0
          </text>

          <text x="0" y="78" textAnchor="middle" fontSize="9" fill="#166534">
            Import / Export
          </text>
          <text x="0" y="92" textAnchor="middle" fontSize="8" fill="#666">
            Net Metering Enabled
          </text>

          {/* Import/Export indicators */}
          <g transform="translate(-55, 25)">
            <circle cx="0" cy="0" r="8" fill="#dc2626" stroke="#991b1b" strokeWidth="1.5" />
            <path d="M 0,-4 L 0,4 M -3,1 L 0,4 L 3,1" stroke="white" strokeWidth="2" fill="none" />
            <text x="0" y="18" fontSize="7" fill="#666" textAnchor="middle">Import</text>
          </g>

          <g transform="translate(55, 25)">
            <circle cx="0" cy="0" r="8" fill="#16a34a" stroke="#166534" strokeWidth="1.5" />
            <path d="M 0,4 L 0,-4 M -3,-1 L 0,-4 L 3,-1" stroke="white" strokeWidth="2" fill="none" />
            <text x="0" y="18" fontSize="7" fill="#666" textAnchor="middle">Export</text>
          </g>
        </g>
      );
      currentY += 140;

      // ===== GRID CONNECTION (DETAILED) =====
      elements.push(
        <g key={`grid-${invIdx}`} transform={`translate(480, ${currentY})`}>
          {/* Main MCB before grid */}
          <g transform="translate(0, 0)">
            <rect x="-35" y="-10" width="70" height="52"
              fill="rgba(251,191,36,0.2)" stroke="#f59e0b" strokeWidth="2" rx="4" />
            <rect x="-10" y="0" width="20" height="30"
              fill="white" stroke="#333" strokeWidth="1.8" rx="2" />
            <circle cx="0" cy="8" r="4" fill="none" stroke="#333" strokeWidth="1.5" />
            <circle cx="0" cy="22" r="4" fill="none" stroke="#333" strokeWidth="1.5" />
            <text x="0" y="-5" textAnchor="middle" fontSize="8" fontWeight="bold" fill="#333">Main MCB</text>
            <text x="0" y="38" textAnchor="middle" fontSize="7" fill="#333">
              {Math.ceil(protection.acMcb * 1.25 / 5) * 5}A
            </text>
          </g>

          {/* Grid box */}
          <rect x="-150" y="60" width="300" height="100"
            fill="url(#gridGrad)" stroke="#16a34a" strokeWidth="4" rx="10" />

          <defs>
            <linearGradient id="gridGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#d1fae5" />
              <stop offset="100%" stopColor="#a7f3d0" />
            </linearGradient>
          </defs>

          {/* Grid icon */}
          <g transform="translate(-95, 92)">
            <rect x="-16" y="-16" width="32" height="32"
              fill="none" stroke="#166534" strokeWidth="2.5" rx="3" />
            <line x1="-11" y1="-11" x2="11" y2="11" stroke="#166534" strokeWidth="2.5" />
            <line x1="-11" y1="11" x2="11" y2="-11" stroke="#166534" strokeWidth="2.5" />
            <circle cx="0" cy="0" r="22" fill="none" stroke="#166534" strokeWidth="2.5" />
          </g>

          <text x="0" y="92" textAnchor="middle" fontSize="20" fontWeight="bold" fill="#166534">
            UTILITY GRID
          </text>
          <text x="0" y="113" textAnchor="middle" fontSize="14" fill="#166534">
            {invSpec.phaseType || 'Single Phase'}
          </text>
          <text x="0" y="132" textAnchor="middle" fontSize="12" fill="#166534">
            {invSpec.phaseType?.includes('Three') ? '400V AC' : '230V AC'} • 50Hz
          </text>
          <text x="0" y="149" textAnchor="middle" fontSize="9" fill="#166534" fontStyle="italic">
            Net Metering Connection Point
          </text>

          {/* Phase indicators for 3-phase */}
          {invSpec.phaseType?.includes('Three') && (
            <g transform="translate(70, 92)">
              <circle cx="0" cy="-12" r="7" fill="#ef4444" />
              <text x="12" y="-9" fontSize="8" fill="#333">L1 (R)</text>

              <circle cx="0" cy="3" r="7" fill="#eab308" />
              <text x="12" y="6" fontSize="8" fill="#333">L2 (Y)</text>

              <circle cx="0" cy="18" r="7" fill="#3b82f6" />
              <text x="12" y="21" fontSize="8" fill="#333">L3 (B)</text>

              <rect x="-2" y="30" width="4" height="10" fill="#9ca3af" />
              <text x="12" y="38" fontSize="8" fill="#333">N</text>
            </g>
          )}

          {/* Connection lines */}
          <line x1="0" y1="42" x2="0" y2="60" stroke="#ef4444" strokeWidth="5" />
          {invSpec.phaseType?.includes('Three') && (
            <>
              <line x1="15" y1="42" x2="15" y2="60" stroke="#ef4444" strokeWidth="5" />
              <line x1="30" y1="42" x2="30" y2="60" stroke="#ef4444" strokeWidth="5" />
              <line x1="-15" y1="42" x2="-15" y2="60" stroke="#3b82f6" strokeWidth="5" />
            </>
          )}
        </g>
      );
      currentY += 200;

      // Continue in next part...
    });

    return elements;
  }, [store.inverters, store.subArrays, store.projectConfig]);

  const handleExport = () => {
    const svgEl = document.getElementById('sld-svg');
    if (!svgEl) return;
    const svgData = new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([svgData], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SLD_${Date.now()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="studio-canvas-area" style={{ background: '#0f1117', overflow: 'auto' }}>
      {/* Export button */}
      <div style={{
        position: 'absolute', top: 12, right: 12, zIndex: 30,
        display: 'flex', gap: 8,
      }}>
        <button className="topbar-action-btn" onClick={handleExport}>
           Export SVG
        </button>
      </div>

      {store.inverters.length === 0 ? (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          height: '100%', color: '#64748b', fontSize: 14,
        }}>
          No inverters placed. Add an inverter from the toolbar to generate the SLD.
        </div>
      ) : (
        <svg id="sld-svg" width="100%" height={3000} viewBox="0 0 1100 3000"
          style={{ minHeight: '100%', background: 'white' }}>
          
          {/* Title Block */}
          <rect x="40" y="30" width="1020" height="80"
            fill="#1e40af" stroke="#1e3a8a" strokeWidth="3" rx="6" />
          <text x="550" y="60" textAnchor="middle" fill="white" fontSize="26" fontWeight="bold">
            SINGLE LINE DIAGRAM (SLD)
          </text>
          <text x="550" y="88" textAnchor="middle" fill="white" fontSize="16">
            Professional Solar PV System Design
          </text>
          <text x="1050" y="100" textAnchor="end" fill="white" fontSize="10">
            CEA 2013 | IEC 62446 | IS 732
          </text>

          {diagram}

          {/* Footer */}
          <g transform="translate(40, 2900)">
            <line x1="0" y1="0" x2="1020" y2="0" stroke="#cbd5e1" strokeWidth="1.5" />
            <text x="10" y="18" fontSize="9" fill="#64748b">
              Document: Single Line Diagram | Generated: {new Date().toLocaleDateString()}
            </text>
            <text x="1010" y="18" fontSize="9" fill="#64748b" textAnchor="end">
              Revision: 1.0
            </text>
          </g>
        </svg>
      )}
    </div>
  );
}
