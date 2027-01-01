import React from 'react';
import type { SLDConfiguration } from '../../utils/sld-calculator';

interface SLDDiagramProps {
  config: SLDConfiguration;
  showTitle?: boolean;
  projectName?: string;
}

export const SLDDiagram: React.FC<SLDDiagramProps> = ({
  config,
  projectName = "ROOFTOP SOLAR POWER PLANT"
}) => {
  const { stringConfig, inverter, panel } = config;

  const width = 1600;
  const height = 1100;
  const margin = 20;

  // Split strings into roughly two or more arrays for visual balance
  const totalStrings = stringConfig.stringsInParallel;
  const arrays: { name: string; strings: number; panelsPerString: number }[] = [];
  if (totalStrings <= 6) {
    arrays.push({ name: 'ARRAY - 1', strings: totalStrings, panelsPerString: stringConfig.panelsPerString });
  } else {
    const half = Math.ceil(totalStrings / 2);
    arrays.push({ name: 'ARRAY - 1', strings: half, panelsPerString: stringConfig.panelsPerString });
    arrays.push({ name: 'ARRAY - 2', strings: totalStrings - half, panelsPerString: stringConfig.panelsPerString });
  }

  return (
    <svg 
      width={width} 
      height={height} 
      viewBox={`0 0 ${width} ${height}`}
      xmlns="http://www.w3.org/2000/svg"
      style={{ backgroundColor: 'white', fontFamily: 'Arial, sans-serif' }}
    >
      <defs>
        <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <rect width="20" height="20" fill="none" stroke="#e5e7eb" strokeWidth="0.5" />
        </pattern>
        <linearGradient id="panelGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#1e3a8a" />
          <stop offset="100%" stopColor="#1e40af" />
        </linearGradient>
      </defs>

      {/* Grid Background */}
      <rect x="0" y="0" width={width} height={height} fill="url(#grid)" />

      {/* Main Border */}
      <rect x={margin} y={margin} width={width - 2 * margin} height={height - 2 * margin} 
        fill="none" stroke="#000" strokeWidth="2" />
      <rect x={margin + 5} y={margin + 5} width={width - 2 * margin - 10} height={height - 2 * margin - 10} 
        fill="none" stroke="#000" strokeWidth="1" />

      {/* TITLE BLOCK */}
      <g transform={`translate(${margin}, ${height - margin - 80})`}>
        <rect x="0" y="0" width={width - 2 * margin} height="80" fill="none" stroke="#000" strokeWidth="2" />
        <line x1="600" y1="0" x2="600" y2="80" stroke="#000" strokeWidth="1" />
        <line x1="1200" y1="0" x2="1200" y2="80" stroke="#000" strokeWidth="1" />
        
        <text x="300" y="45" textAnchor="middle" fontSize="24" fontWeight="bold" fill="#000">
          SINGLE LINE DIAGRAM FOR {projectName.toUpperCase()}
        </text>
        
        <text x="620" y="30" fontSize="16" fill="#000">TOTAL CAPACITY OF MODULES</text>
        <text x="900" y="30" fontSize="16" fontWeight="bold" fill="#000">: {config.systemKw.toFixed(2)} KW</text>
        
        <text x="620" y="60" fontSize="16" fill="#000">TOTAL CAPACITY OF INVERTER</text>
        <text x="900" y="60" fontSize="16" fontWeight="bold" fill="#000">: {inverter.capacityKw} KW</text>

        <g transform="translate(1220, 15)">
          <text x="0" y="10" fontSize="10">CLIENT:</text>
          <text x="50" y="10" fontSize="10" fontWeight="bold">{projectName}</text>
          <text x="0" y="35" fontSize="10">VENDOR:</text>
          <text x="50" y="35" fontSize="10" fontWeight="bold">SOLAR STUDIO INC.</text>
          <text x="0" y="60" fontSize="10">TITLE:</text>
          <text x="50" y="60" fontSize="10">SINGLE LINE DIAGRAM</text>
        </g>
      </g>

      {/* LEGEND & KEY PLAN */}
      <g transform={`translate(${width - margin - 220}, ${margin + 10})`}>
        <rect x="0" y="0" width="200" height="150" fill="none" stroke="#000" />
        <text x="100" y="20" textAnchor="middle" fontSize="12" fontWeight="bold">KEY PLAN</text>
        {/* Fake Map */}
        <rect x="10" y="30" width="180" height="110" fill="#f1f5f9" />
        <path d="M 20 50 L 80 40 L 150 70 L 120 120 L 40 100 Z" fill="#bbf7d0" stroke="#22c55e" />
        <rect x="70" y="70" width="30" height="20" fill="#f87171" />
        <circle cx="85" cy="80" r="3" fill="blue" />
        <line x1="85" y1="80" x2="85" y2="10" stroke="black" strokeDasharray="2,2" />
        
        <rect x="0" y="160" width="200" height="250" fill="none" stroke="#000" />
        <text x="10" y="180" fontSize="12" fontWeight="bold">LEGENDS:-</text>
        <line x1="0" y1="190" x2="200" y2="190" stroke="#000" />
        
        {/* Legend Items */}
        <g transform="translate(10, 205)">
          <rect x="0" y="0" width="20" height="10" fill="url(#panelGrad)" />
          <text x="40" y="8" fontSize="10">PV MODULE</text>
          
          <rect x="0" y="20" width="20" height="4" fill="red" />
          <text x="40" y="26" fontSize="10">DC CABLE (+)</text>
          
          <rect x="0" y="35" width="20" height="4" fill="black" />
          <text x="40" y="41" fontSize="10">DC CABLE (-)</text>
          
          <rect x="0" y="50" width="20" height="4" fill="#22c55e" strokeDasharray="2,2" />
          <text x="40" y="56" fontSize="10">EARTHING CABLE</text>
          
          <rect x="0" y="65" width="20" height="4" fill="#f472b6" />
          <text x="40" y="71" fontSize="10">AC CABLE</text>
          
          <rect x="0" y="80" width="20" height="15" fill="#e2e8f0" stroke="#000" />
          <text x="40" y="92" fontSize="10">INVERTER</text>
        </g>

        <rect x="0" y="420" width="200" height="120" fill="none" stroke="#000" />
        <text x="10" y="435" fontSize="10" fontWeight="bold">SUMMARY</text>
        <line x1="0" y1="440" x2="200" y2="440" stroke="#000" />
        <text x="10" y="455" fontSize="9">PROPOSED CAPACITY: {config.systemKw.toFixed(1)} kWp</text>
        <text x="10" y="470" fontSize="9">TOTAL NO. OF PV MODULES: {stringConfig.totalPanels}</text>
        <text x="10" y="485" fontSize="9">PV MODULE CAPACITY: {panel.wattage}Wp</text>
        <text x="10" y="500" fontSize="9">INVERTER CAPACITY: {inverter.capacityKw}kW</text>
      </g>

      {/* ARRAYS SECTION (Left) */}
      <g transform="translate(60, 60)">
        {arrays.map((arr, arrIdx) => (
          <g key={arrIdx} transform={`translate(${arrIdx * 280}, 0)`}>
            <text x="100" y="0" fontSize="18" fontWeight="bold">{arr.name}</text>
            <text x="100" y="20" fontSize="10" fill="#4b5563">
              TOTAL STRING : {arr.strings} | {arr.panelsPerString} PANEL EACH
            </text>
            
            {/* Draw strings */}
            {Array.from({ length: arr.strings }).map((_, strIdx) => (
              <g key={strIdx} transform={`translate(20, ${40 + strIdx * 120})`}>
                <text x="-15" y="50" fontSize="12" fill="#16a34a" fontWeight="bold">S{strIdx + 1 + (arrIdx * arrays[0].strings)}</text>
                <circle cx="-5" cy="45" r="12" fill="none" stroke="#16a34a" strokeWidth="2" />
                
                {/* Array Block Representation */}
                <g transform="translate(20, 0)">
                  <rect x="0" y="0" width="160" height="80" fill="url(#panelGrad)" stroke="#1e3a8a" strokeWidth="2" />
                  {/* Grid lines inside array */}
                  <line x1="40" y1="0" x2="40" y2="80" stroke="rgba(255,255,255,0.3)" />
                  <line x1="80" y1="0" x2="80" y2="80" stroke="rgba(255,255,255,0.3)" />
                  <line x1="120" y1="0" x2="120" y2="80" stroke="rgba(255,255,255,0.3)" />
                  <line x1="0" y1="40" x2="160" y2="40" stroke="rgba(255,255,255,0.3)" />
                  <text x="80" y="45" textAnchor="middle" fill="white" fontSize="10" fontWeight="bold">
                    {arr.panelsPerString} PANELS
                  </text>
                </g>
                
                {/* Connection Lines from string */}
                <line x1="180" y1="20" x2="220 + arrIdx*50" y2="20" stroke="red" strokeWidth="2" />
                <line x1="180" y1="60" x2="230 + arrIdx*50" y2="60" stroke="black" strokeWidth="2" />
              </g>
            ))}
            
            {/* Side Label */}
            <g transform={`translate(-10, 400) rotate(-90)`}>
              <text x="0" y="0" fontSize="14" fill="#374151" fontWeight="bold">
                {arr.strings * arr.panelsPerString} PANELS - {config.panel.wattage}W TOPCON
              </text>
            </g>
          </g>
        ))}

        {/* Vertical Collector Lines */}
        <line x1="220" y1="60" x2="220" y2="780" stroke="red" strokeWidth="3" />
        <line x1="230" y1="100" x2="230" y2="790" stroke="black" strokeWidth="3" />
        
        {arrays.length > 1 && (
          <>
            <line x1="550" y1="60" x2="550" y2="780" stroke="red" strokeWidth="3" />
            <line x1="560" y1="100" x2="560" y2="790" stroke="black" strokeWidth="3" />
            
            {/* Join them at the bottom */}
            <line x1="220" y1="780" x2="550" y2="780" stroke="red" strokeWidth="3" />
            <line x1="230" y1="790" x2="560" y2="790" stroke="black" strokeWidth="3" />
          </>
        )}
      </g>

      {/* GI Mounting Structure & LA (Bottom Left) */}
      <g transform="translate(60, 850)">
        <text x="0" y="0" fontSize="12" fontWeight="bold" fontStyle="italic">GI MOUNTING STRUCTURE</text>
        <path d="M 60 20 L 60 100 M 40 40 L 80 40 M 30 60 L 90 60 M 20 80 L 100 80" stroke="#6b7280" strokeWidth="3" />
        <rect x="40" y="100" width="40" height="10" fill="#9ca3af" />
        
        <g transform="translate(180, -20)">
          <path d="M 20 0 L 20 80 M 0 20 L 20 0 L 40 20" fill="none" stroke="#b45309" strokeWidth="4" />
          <text x="50" y="30" fontSize="12" fontWeight="bold">LIGHTING ARRESTOR</text>
          <line x1="20" y1="80" x2="20" y2="120" stroke="#22c55e" strokeWidth="2" strokeDasharray="4,2" />
          <rect x="10" y="120" width="20" height="20" fill="#22c55e" />
          <text x="35" y="130" fontSize="8">EARTHING PIT</text>
        </g>
      </g>

      {/* MIDDLE SECTION: DCDB & Inverter */}
      <g transform="translate(640, 450)">
        {/* DC cable coming from arrays */}
        <line x1="-80" y1="330" x2="-20" y2="330" stroke="red" strokeWidth="3" />
        <line x1="-80" y1="340" x2="-20" y2="340" stroke="black" strokeWidth="3" />
        <text x="-60" y="320" fontSize="10">4 SQMM DC CABLE</text>

        {/* DCDB */}
        <text x="0" y="-10" fontSize="14" fontWeight="bold">DCDB {stringConfig.stringsInParallel} IN {Math.min(inverter.mpptCount * 2, stringConfig.stringsInParallel)} OUT</text>
        <rect x="0" y="0" width="120" height="140" fill="#e5e5e5" stroke="#737373" strokeWidth="3" rx="4" />
        <rect x="10" y="10" width="100" height="120" fill="#f5f5f5" stroke="#a3a3a3" strokeWidth="1" />
        {/* Internals of DCDB */}
        <rect x="20" y="30" width="20" height="40" fill="white" stroke="#000" />
        <rect x="50" y="30" width="20" height="40" fill="white" stroke="#000" />
        <rect x="80" y="30" width="20" height="40" fill="white" stroke="#000" />
        <line x1="-20" y1="330" x2="10" y2="120" stroke="red" strokeWidth="3" />
        <line x1="-20" y1="340" x2="30" y2="120" stroke="black" strokeWidth="3" />
        
        {/* Inverter */}
        <g transform="translate(180, -40)">
          <text x="0" y="-10" fontSize="14" fontWeight="bold">{inverter.capacityKw} KW {inverter.phase === 'Three' ? '3PH' : '1PH'} INVERTER</text>
          <text x="0" y="5" fontSize="12" fontWeight="bold" fill="#0369a1">{config.inverter.brand || ''}</text>
          
          <rect x="0" y="15" width="140" height="160" fill="#e0f2fe" stroke="#0284c7" strokeWidth="4" rx="8" />
          <rect x="20" y="35" width="100" height="60" fill="#0f172a" rx="2" />
          <text x="70" y="65" fill="#10b981" fontSize="16" textAnchor="middle" fontFamily="monospace">{inverter.capacityKw}.0 kW</text>
          <circle cx="70" cy="120" r="15" fill="#cbd5e1" stroke="#94a3b8" strokeWidth="2" />
          <rect x="10" y="150" width="120" height="15" fill="#94a3b8" />
        </g>

        {/* Wiring from DCDB to Inverter */}
        <line x1="120" y1="50" x2="180" y2="50" stroke="red" strokeWidth="3" />
        <line x1="120" y1="70" x2="180" y2="70" stroke="black" strokeWidth="3" />
        <text x="125" y="45" fontSize="9">6 SQMM DC</text>

        {/* Internet Module */}
        <g transform="translate(240, 185)">
          <rect x="0" y="0" width="10" height="30" fill="#a855f7" />
          <line x1="5" y1="30" x2="5" y2="60" stroke="#a855f7" strokeWidth="2" />
          <text x="-30" y="75" fontSize="9" fill="#a855f7">WIFI / INTERNET</text>
        </g>
      </g>

      {/* RIGHT SECTION: ACDB & METERS */}
      <g transform="translate(980, 410)">
        {/* ACDB */}
        <text x="0" y="-10" fontSize="14" fontWeight="bold">ACDB {inverter.phase === 'Three' ? '3PH' : '1PH'}</text>
        <rect x="0" y="0" width="100" height="120" fill="#fed7aa" stroke="#f97316" strokeWidth="3" rx="4" />
        <rect x="15" y="20" width="70" height="80" fill="white" stroke="#fdba74" />
        {/* ACDB Breakers */}
        <rect x="25" y="30" width="15" height="30" fill="#cbd5e1" />
        <rect x="45" y="30" width="15" height="30" fill="#cbd5e1" />
        <rect x="65" y="30" width="15" height="30" fill="#cbd5e1" />

        {/* AC Wiring from Inverter to ACDB */}
        <path d="M -160 180 L -160 210 L -40 210 L -40 60 L 0 60" fill="none" stroke="#f472b6" strokeWidth="4" />
        <text x="-150" y="225" fontSize="10">4 CORE FLEXI 10SQMM AC CABLE</text>

        {/* Meters */}
        {/* LOTO Meter */}
        <g transform="translate(180, 250)">
          <rect x="0" y="0" width="80" height="100" fill="#f1f5f9" stroke="#94a3b8" strokeWidth="2" />
          <circle cx="40" cy="40" r="25" fill="white" stroke="#64748b" />
          <text x="40" y="45" textAnchor="middle" fontSize="10">LOTO</text>
          <text x="-15" y="50" transform="rotate(-90 -15 50)" fontSize="12" fontWeight="bold">LOTO METER</text>
        </g>

        {/* Solar Meter */}
        <g transform="translate(300, 250)">
          <rect x="0" y="0" width="80" height="100" fill="#f1f5f9" stroke="#94a3b8" strokeWidth="2" />
          <circle cx="40" cy="40" r="25" fill="white" stroke="#64748b" />
          <text x="40" y="45" textAnchor="middle" fontSize="10">kWh</text>
          <text x="95" y="50" transform="rotate(-90 95 50)" fontSize="12" fontWeight="bold">SOLAR METER</text>
        </g>

        {/* Wiring ACDB to Meters */}
        <path d="M 100 60 L 140 60 L 140 300 L 180 300" fill="none" stroke="#fb923c" strokeWidth="4" />
        <text x="145" y="180" fontSize="10">4 CORE 70 SQMM AC</text>

        {/* Meter to Meter to Panel */}
        <line x1="260" y1="300" x2="300" y2="300" stroke="#fb923c" strokeWidth="4" />

        {/* Existing LT Panel */}
        <g transform="translate(-160, 250)">
          <rect x="0" y="0" width="140" height="100" fill="#e5e5e5" stroke="#737373" strokeWidth="2" />
          <text x="70" y="45" textAnchor="middle" fontSize="14" fontWeight="bold">EXISTING LT</text>
          <text x="70" y="65" textAnchor="middle" fontSize="14" fontWeight="bold">PANEL</text>
        </g>

        <path d="M 340 350 L 340 380 L -80 380 L -80 350" fill="none" stroke="#fb923c" strokeWidth="4" />
        <text x="100" y="375" fontSize="10">4 CORE 70 SQMM ARMOURED AC CABLE</text>

        {/* Net Meter */}
        <g transform="translate(-320, 250)">
          <text x="40" y="-10" textAnchor="middle" fontSize="12" fontWeight="bold">NET METER</text>
          <text x="40" y="5" textAnchor="middle" fontSize="12" fontWeight="bold">TATA -DDL</text>
          <rect x="0" y="15" width="80" height="100" fill="#f8fafc" stroke="#64748b" strokeWidth="2" />
          <rect x="15" y="30" width="50" height="20" fill="#334155" />
          <text x="40" y="45" fill="#4ade80" fontSize="12" textAnchor="middle" fontFamily="monospace">102.4</text>
          <circle cx="40" cy="80" r="15" fill="#cbd5e1" stroke="#94a3b8" />
        </g>

        <line x1="-160" y1="300" x2="-240" y2="300" stroke="#fb923c" strokeWidth="4" />
      </g>

      {/* Earthing System Lines */}
      <g id="earthing-network">
        {/* Horizontal earth bus at the bottom */}
        <line x1="120" y1="940" x2="1100" y2="940" stroke="#22c55e" strokeWidth="2" strokeDasharray="6,4" />
        <text x="500" y="935" fontSize="10" fill="#16a34a">EARTHING CABLE 6SQMM-DC</text>
        
        <line x1="120" y1="960" x2="1400" y2="960" stroke="#22c55e" strokeWidth="2" strokeDasharray="6,4" />
        <text x="500" y="955" fontSize="10" fill="#16a34a">EARTHING CABLE 6SQMM-AC</text>

        {/* Drops to earth bus */}
        {/* Array earth */}
        <line x1="120" y1="840" x2="120" y2="960" stroke="#22c55e" strokeWidth="2" strokeDasharray="4,2" />
        {/* Inverter earth */}
        <line x1="860" y1="600" x2="860" y2="960" stroke="#22c55e" strokeWidth="2" strokeDasharray="4,2" />
        {/* ACDB earth */}
        <line x1="1020" y1="530" x2="1020" y2="960" stroke="#22c55e" strokeWidth="2" strokeDasharray="4,2" />
      </g>

    </svg>
  );
};

export default SLDDiagram;
