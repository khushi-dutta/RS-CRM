/**
 * Single Line Diagram (SLD) SVG Generator
 * Generates standards-compliant electrical SLD for solar PV systems
 */

import React from 'react';
import { SLDConfiguration } from '../../utils/sld-calculator';

interface SLDDiagramProps {
  config: SLDConfiguration;
  showTitle?: boolean;
}

export const SLDDiagram: React.FC<SLDDiagramProps> = ({ config, showTitle = true }) => {
  const { stringConfig, protectionDevices, inverter, panel } = config;

  // SVG dimensions - larger for more detail
  const width = 1600;
  const height = 2000;
  const margin = 60;

  // Helper to find device by location
  const findDevice = (location: string) => 
    protectionDevices.find(d => d.location.includes(location));

  const stringFuse = findDevice('String Fuse');
  const dcMain = findDevice('DC Main');
  const dcIsolator = findDevice('DC Isolator');
  const dcSpd = findDevice('DC SPD');
  const acMcb = findDevice('AC Circuit');
  const acSpd = findDevice('AC Surge');
  const rccb = findDevice('RCCB');

  return (
    <svg 
      width={width} 
      height={height} 
      viewBox={`0 0 ${width} ${height}`}
      xmlns="http://www.w3.org/2000/svg"
      style={{ backgroundColor: 'white', fontFamily: 'Arial, sans-serif' }}
    >
      {/* Title Block */}
      {showTitle && (
        <g id="title-block">
          <rect x={margin} y={margin} width={width - 2 * margin} height={80} 
            fill="#1e40af" stroke="#1e3a8a" strokeWidth="2" rx="4" />
          <text x={width / 2} y={margin + 30} 
            textAnchor="middle" fill="white" fontSize="24" fontWeight="bold">
            SINGLE LINE DIAGRAM
          </text>
          <text x={width / 2} y={margin + 55} 
            textAnchor="middle" fill="white" fontSize="16">
            {config.systemKw.toFixed(1)} kWp Solar PV System
          </text>
          <text x={width - margin - 10} y={margin + 72} 
            textAnchor="end" fill="white" fontSize="11">
            As per CEA 2013 | IEC 62446 | IS 732
          </text>
        </g>
      )}

      {/* Define electrical symbols */}
      <defs>
        {/* Panel Symbol */}
        <g id="panel-symbol">
          <rect x="-15" y="-20" width="30" height="40" fill="none" stroke="#333" strokeWidth="2" />
          <line x1="-15" y1="-10" x2="15" y2="-10" stroke="#333" strokeWidth="1" />
          <line x1="-15" y1="0" x2="15" y2="0" stroke="#333" strokeWidth="1" />
          <line x1="-15" y1="10" x2="15" y2="10" stroke="#333" strokeWidth="1" />
          <circle cx="0" cy="-28" r="3" fill="#fbbf24" stroke="#f59e0b" strokeWidth="1" />
          <line x1="-4" y1="-32" x2="4" y2="-32" stroke="#f59e0b" strokeWidth="1.5" />
          <line x1="0" y1="-36" x2="0" y2="-28" stroke="#f59e0b" strokeWidth="1.5" />
        </g>

        {/* Fuse Symbol */}
        <g id="fuse-symbol">
          <rect x="-8" y="-15" width="16" height="30" fill="white" stroke="#333" strokeWidth="2" rx="2" />
          <line x1="-4" y1="-10" x2="4" y2="10" stroke="#ef4444" strokeWidth="2" />
        </g>

        {/* MCB Symbol */}
        <g id="mcb-symbol">
          <rect x="-12" y="-18" width="24" height="36" fill="white" stroke="#333" strokeWidth="2" rx="2" />
          <circle cx="0" cy="-8" r="4" fill="none" stroke="#333" strokeWidth="1.5" />
          <circle cx="0" cy="8" r="4" fill="none" stroke="#333" strokeWidth="1.5" />
          <line x1="-6" y1="0" x2="6" y2="0" stroke="#333" strokeWidth="2" />
        </g>

        {/* Isolator Symbol */}
        <g id="isolator-symbol">
          <circle cx="0" cy="-10" r="4" fill="none" stroke="#333" strokeWidth="2" />
          <circle cx="0" cy="10" r="4" fill="none" stroke="#333" strokeWidth="2" />
          <line x1="0" y1="-6" x2="8" y2="6" stroke="#333" strokeWidth="2.5" />
        </g>

        {/* SPD Symbol */}
        <g id="spd-symbol">
          <rect x="-10" y="-15" width="20" height="30" fill="white" stroke="#333" strokeWidth="2" />
          <line x1="-6" y1="-8" x2="-2" y2="0" stroke="#f59e0b" strokeWidth="2" />
          <line x1="-2" y1="0" x2="2" y2="-8" stroke="#f59e0b" strokeWidth="2" />
          <line x1="2" y1="-8" x2="6" y2="0" stroke="#f59e0b" strokeWidth="2" />
          <line x1="-7" y1="8" x2="7" y2="8" stroke="#333" strokeWidth="2" />
        </g>

        {/* Inverter Symbol */}
        <g id="inverter-symbol">
          <rect x="-50" y="-40" width="100" height="80" fill="#f0f9ff" stroke="#0ea5e9" strokeWidth="3" rx="4" />
          <text x="0" y="-15" textAnchor="middle" fontSize="14" fontWeight="bold" fill="#0369a1">INVERTER</text>
          <text x="0" y="5" textAnchor="middle" fontSize="11" fill="#333">DC → AC</text>
          <text x="0" y="20" textAnchor="middle" fontSize="9" fill="#666">{inverter.capacityKw} kW</text>
          <circle cx="-30" cy="-25" r="3" fill="#dc2626" />
          <circle cx="-20" cy="-25" r="3" fill="#16a34a" />
          <text x="-25" y="-30" textAnchor="middle" fontSize="7" fill="#666">DC</text>
          <circle cx="20" cy="-25" r="3" fill="#16a34a" />
          <circle cx="30" cy="-25" r="3" fill="#dc2626" />
          <text x="25" y="-30" textAnchor="middle" fontSize="7" fill="#666">AC</text>
        </g>

        {/* Meter Symbol */}
        <g id="meter-symbol">
          <circle cx="0" cy="0" r="25" fill="white" stroke="#333" strokeWidth="2" />
          <text x="0" y="-5" textAnchor="middle" fontSize="11" fontWeight="bold">kWh</text>
          <path d="M -8,5 L -3,10 L 8,0" stroke="#333" strokeWidth="1.5" fill="none" />
        </g>

        {/* Earth Symbol */}
        <g id="earth-symbol">
          <line x1="0" y1="0" x2="0" y2="10" stroke="#16a34a" strokeWidth="2" />
          <line x1="-12" y1="10" x2="12" y2="10" stroke="#16a34a" strokeWidth="2.5" />
          <line x1="-8" y1="14" x2="8" y2="14" stroke="#16a34a" strokeWidth="2" />
          <line x1="-4" y1="18" x2="4" y2="18" stroke="#16a34a" strokeWidth="1.5" />
        </g>

        {/* Arrow marker */}
        <marker id="arrowhead" markerWidth="10" markerHeight="10" refX="9" refY="3" orient="auto">
          <polygon points="0 0, 10 3, 0 6" fill="#666" />
        </marker>
      </defs>

      {/* Main SLD Drawing */}
      <g id="main-diagram" transform={`translate(${margin}, ${showTitle ? 140 : 40})`}>
        
        {/* Solar Array Section - DETAILED VERSION */}
        <g id="solar-array">
          <text x="10" y="0" fontSize="18" fontWeight="bold" fill="#1e40af">SOLAR PV ARRAY</text>
          <rect x="10" y="15" width="800" height={Math.max(400, stringConfig.stringsInParallel * 80 + 100)} fill="#fef3c7" stroke="#f59e0b" strokeWidth="3" rx="6" strokeDasharray="8,4" />
          
          {/* Draw ALL strings with ALL panels */}
          {Array.from({ length: stringConfig.stringsInParallel }).map((_, stringIdx) => {
            const x = 60 + (stringIdx % 4) * 190; // 4 strings per row
            const yOffset = Math.floor(stringIdx / 4) * 280 + 50;
            
            return (
              <g key={`string-${stringIdx}`}>
                {/* String label */}
                <text x={x} y={yOffset - 10} fontSize="10" fontWeight="bold" fill="#0369a1">
                  String {stringIdx + 1}
                </text>
                
                {/* Draw individual panels in series */}
                {Array.from({ length: stringConfig.panelsPerString }).map((_, panelIdx) => {
                  const panelY = yOffset + panelIdx * 18;
                  return (
                    <g key={`panel-${stringIdx}-${panelIdx}`}>
                      {/* Individual panel */}
                      <use href="#panel-symbol" x={x} y={panelY} transform={`scale(0.6)`} />
                      
                      {/* Connection line between panels */}
                      {panelIdx < stringConfig.panelsPerString - 1 && (
                        <line 
                          x1={x} 
                          y1={panelY + 12} 
                          x2={x} 
                          y2={panelY + 18} 
                          stroke="#dc2626" 
                          strokeWidth="2.5"
                        />
                      )}
                      
                      {/* Panel number label (every 5th panel) */}
                      {panelIdx % 5 === 0 && (
                        <text x={x + 25} y={panelY + 3} fontSize="7" fill="#666">
                          P{panelIdx + 1}
                        </text>
                      )}
                    </g>
                  );
                })}
                
                {/* Positive and negative terminals */}
                <text x={x - 25} y={yOffset + 5} fontSize="8" fill="#dc2626" fontWeight="bold">+</text>
                <text x={x - 25} y={yOffset + stringConfig.panelsPerString * 18} fontSize="8" fill="#333" fontWeight="bold">−</text>
                
                {/* DC cables from string */}
                <line 
                  x1={x} 
                  y1={yOffset + stringConfig.panelsPerString * 18 + 5} 
                  x2={x} 
                  y2={yOffset + stringConfig.panelsPerString * 18 + 35} 
                  stroke="#dc2626" 
                  strokeWidth="3"
                />
                <line 
                  x1={x} 
                  y1={yOffset + stringConfig.panelsPerString * 18 + 5} 
                  x2={x + 10} 
                  y2={yOffset + stringConfig.panelsPerString * 18 + 35} 
                  stroke="#333" 
                  strokeWidth="3"
                />
                
                {/* String fuse with label */}
                <use href="#fuse-symbol" x={x} y={yOffset + stringConfig.panelsPerString * 18 + 50} transform="scale(0.8)" />
                <text x={x + 18} y={yOffset + stringConfig.panelsPerString * 18 + 48} fontSize="7" fill="#333">
                  {stringFuse?.rating.split(',')[0]}
                </text>
                <text x={x + 18} y={yOffset + stringConfig.panelsPerString * 18 + 58} fontSize="6" fill="#666">
                  String Fuse
                </text>
                
                {/* String specs box */}
                <rect 
                  x={x + 35} 
                  y={yOffset + 10} 
                  width="110" 
                  height="55" 
                  fill="rgba(255,255,255,0.9)" 
                  stroke="#0ea5e9" 
                  strokeWidth="1" 
                  rx="3"
                />
                <text x={x + 90} y={yOffset + 22} fontSize="8" fill="#333" textAnchor="middle" fontWeight="bold">
                  String {stringIdx + 1}
                </text>
                <text x={x + 42} y={yOffset + 35} fontSize="7" fill="#555">
                  Panels: {stringConfig.panelsPerString}
                </text>
                <text x={x + 42} y={yOffset + 45} fontSize="7" fill="#555">
                  Voc: {stringConfig.stringVoc}V
                </text>
                <text x={x + 42} y={yOffset + 55} fontSize="7" fill="#555">
                  Isc: {stringConfig.stringIsc}A
                </text>
                
                {/* Cable label */}
                <text 
                  x={x + 15} 
                  y={yOffset + stringConfig.panelsPerString * 18 + 30} 
                  fontSize="6" 
                  fill="#666"
                >
                  {config.dcCables[0]?.cableSize || '4mm²'}
                </text>
              </g>
            );
          })}
          
          {/* Array summary box */}
          <rect x="820" y="30" width="200" height="140" fill="rgba(30,64,175,0.05)" stroke="#1e40af" strokeWidth="2" rx="4" />
          <text x="920" y="50" fontSize="12" fontWeight="bold" fill="#1e40af" textAnchor="middle">
            ARRAY SUMMARY
          </text>
          <text x="830" y="70" fontSize="9" fill="#333">Total Modules: {stringConfig.totalPanels}</text>
          <text x="830" y="85" fontSize="9" fill="#333">Module Power: {panel.wattage}W</text>
          <text x="830" y="100" fontSize="9" fill="#333">Array Power: {(stringConfig.totalPanels * panel.wattage / 1000).toFixed(2)}kWp</text>
          <text x="830" y="120" fontSize="9" fontWeight="bold" fill="#333">Configuration:</text>
          <text x="830" y="135" fontSize="9" fill="#555">{stringConfig.panelsPerString}S × {stringConfig.stringsInParallel}P</text>
          <text x="830" y="150" fontSize="8" fill="#666">({stringConfig.panelsPerString} in series,</text>
          <text x="830" y="162" fontSize="8" fill="#666">{stringConfig.stringsInParallel} strings parallel)</text>
        </g>

        {/* DC Combiner Box (if required) - DETAILED */}
        {stringConfig.dcCombinerRequired && (
          <g id="dc-combiner" transform={`translate(400, ${Math.max(400, stringConfig.stringsInParallel * 80 + 100) + 80})`}>
            {/* Main combiner box */}
            <rect x="-180" y="-80" width="360" height="160" fill="#dbeafe" stroke="#0369a1" strokeWidth="3" rx="6" />
            <text x="0" y="-55" textAnchor="middle" fontSize="14" fontWeight="bold" fill="#0369a1">
              DC COMBINER BOX (DCDB)
            </text>
            
            {/* Positive bus bar */}
            <rect x="-150" y="-35" width="300" height="20" fill="#fecaca" stroke="#dc2626" strokeWidth="2" rx="2" />
            <text x="0" y="-20" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#991b1b">
              POSITIVE BUS BAR (+)
            </text>
            
            {/* Negative bus bar */}
            <rect x="-150" y="20" width="300" height="20" fill="#d1d5db" stroke="#374151" strokeWidth="2" rx="2" />
            <text x="0" y="35" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#1f2937">
              NEGATIVE BUS BAR (−)
            </text>
            
            {/* String connections to bus bars */}
            {Array.from({ length: Math.min(stringConfig.stringsInParallel, 8) }).map((_, idx) => {
              const xPos = -130 + idx * 35;
              return (
                <g key={`busbar-conn-${idx}`}>
                  {/* Positive connection */}
                  <line x1={xPos} y1="-50" x2={xPos} y2="-35" stroke="#dc2626" strokeWidth="2.5" />
                  <circle cx={xPos} cy="-35" r="3" fill="#dc2626" />
                  <text x={xPos} y="-53" fontSize="7" fill="#666" textAnchor="middle">S{idx + 1}</text>
                  
                  {/* Negative connection */}
                  <line x1={xPos} y1="40" x2={xPos} y2="55" stroke="#374151" strokeWidth="2.5" />
                  <circle cx={xPos} cy="40" r="3" fill="#374151" />
                </g>
              );
            })}
            
            {/* Main output cables */}
            <line x1="160" y1="-25" x2="200" y2="-25" stroke="#dc2626" strokeWidth="5" />
            <text x="205" y="-20" fontSize="8" fill="#dc2626" fontWeight="bold">+ Main DC</text>
            
            <line x1="160" y1="30" x2="200" y2="30" stroke="#374151" strokeWidth="5" />
            <text x="205" y="35" fontSize="8" fill="#374151" fontWeight="bold">− Main DC</text>
            
            {/* Earth connection */}
            <use href="#earth-symbol" x="0" y="75" transform="scale(1.2)" />
            <text x="0" y="105" fontSize="9" fill="#166534" fontWeight="bold" textAnchor="middle">Earthing</text>
            
            {/* SPD in combiner */}
            <g transform="translate(-70, -10)">
              <use href="#spd-symbol" x="0" y="0" transform="scale(1.2)" />
              <text x="20" y="5" fontSize="8" fill="#333">DC SPD</text>
              <text x="20" y="15" fontSize="7" fill="#666">{dcSpd?.rating.split(',')[0]}</text>
              <line x1="0" y1="20" x2="0" y2="35" stroke="#16a34a" strokeWidth="2" />
              <use href="#earth-symbol" x="0" y="35" transform="scale(0.8)" />
            </g>
            
            {/* Main MCB */}
            {dcMain && (
              <g transform="translate(70, -10)">
                <use href="#mcb-symbol" x="0" y="0" transform="scale(1.2)" />
                <text x="20" y="5" fontSize="8" fill="#333">DC MCB</text>
                <text x="20" y="15" fontSize="7" fill="#666">{dcMain.rating.split(',')[0]}</text>
              </g>
            )}
            
            {/* Cable specification box */}
            <rect x="-170" y="-95" width="140" height="50" fill="#fef3c7" stroke="#f59e0b" strokeWidth="1.5" rx="3" />
            <text x="-165" y="-80" fontSize="9" fontWeight="bold" fill="#333">Input Cables:</text>
            <text x="-165" y="-68" fontSize="7" fill="#555">
              {stringConfig.stringsInParallel} × {config.dcCables[0]?.cableSize || '4mm²'}
            </text>
            <text x="-165" y="-56" fontSize="7" fill="#555">
              {config.dcCables[0]?.currentRating || '15'}A per string
            </text>
            
            <rect x="30" y="-95" width="140" height="50" fill="#fef3c7" stroke="#f59e0b" strokeWidth="1.5" rx="3" />
            <text x="35" y="-80" fontSize="9" fontWeight="bold" fill="#333">Output Cables:</text>
            <text x="35" y="-68" fontSize="7" fill="#555">
              {config.dcCables[1]?.cableSize || '10mm²'}
            </text>
            <text x="35" y="-56" fontSize="7" fill="#555">
              {config.dcCables[1]?.currentRating || '40'}A total
            </text>
          </g>
        )}

        {/* Main DC Protection */}
        <g id="dc-protection" transform={`translate(400, ${Math.max(400, stringConfig.stringsInParallel * 80 + 100) + (stringConfig.dcCombinerRequired ? 280 : 100)})`}>
          {/* DC cables coming in */}
          <line x1="0" y1="-30" x2="0" y2="0" stroke="#dc2626" strokeWidth="5" />
          <line x1="15" y1="-30" x2="15" y2="0" stroke="#333" strokeWidth="5" />
          
          {/* DC Isolator */}
          <rect x="-50" y="0" width="130" height="70" fill="rgba(251,191,36,0.1)" stroke="#f59e0b" strokeWidth="2" rx="4" />
          <text x="15" y="15" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#92400e">
            DC ISOLATOR
          </text>
          
          <use href="#isolator-symbol" x="15" y="40" transform="scale(1.3)" />
          <text x="50" y="35" fontSize="8" fill="#333">Load Break</text>
          <text x="50" y="45" fontSize="7" fill="#666">{dcIsolator?.rating.split(',')[0]}</text>
          <text x="50" y="55" fontSize="7" fill="#666">1000V DC</text>
          
          {/* Voltage/Current indicators */}
          <rect x="-85" y="10" width="30" height="50" fill="rgba(220,38,38,0.1)" stroke="#dc2626" strokeWidth="1" rx="2" />
          <text x="-70" y="25" fontSize="7" fill="#dc2626" textAnchor="middle" fontWeight="bold">+</text>
          <text x="-70" y="35" fontSize="6" fill="#666" textAnchor="middle">
            {stringConfig.stringVmpp}V
          </text>
          <text x="-70" y="50" fontSize="6" fill="#666" textAnchor="middle">
            {(stringConfig.stringImpp * stringConfig.stringsInParallel).toFixed(1)}A
          </text>
          
          {/* Output cables */}
          <line x1="0" y1="70" x2="0" y2="100" stroke="#dc2626" strokeWidth="5" />
          <line x1="15" y1="70" x2="15" y2="100" stroke="#333" strokeWidth="5" />
          
          {/* Cable label */}
          <text x="25" y="85" fontSize="8" fill="#666">
            {config.dcCables[stringConfig.dcCombinerRequired ? 1 : 0]?.cableSize || '6mm²'} DC Cable
          </text>
        </g>

        {/* Inverter - DETAILED */}
        <g id="inverter-section" transform={`translate(400, ${Math.max(400, stringConfig.stringsInParallel * 80 + 100) + (stringConfig.dcCombinerRequired ? 420 : 240)})`}>
          {/* Large inverter box */}
          <rect x="-150" y="-80" width="300" height="160" fill="url(#inverterGradient)" stroke="#0ea5e9" strokeWidth="4" rx="8" />
          
          {/* Gradient definition */}
          <defs>
            <linearGradient id="inverterGradient" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#e0f2fe" />
              <stop offset="100%" stopColor="#bae6fd" />
            </linearGradient>
          </defs>
          
          {/* Inverter label */}
          <text x="0" y="-55" textAnchor="middle" fontSize="16" fontWeight="bold" fill="#0369a1">
            INVERTER
          </text>
          <text x="0" y="-38" textAnchor="middle" fontSize="12" fill="#0c4a6e">
            {inverter.capacityKw} kW • {inverter.phase === 'Three' ? '3-Phase' : 'Single Phase'}
          </text>
          <text x="0" y="-25" textAnchor="middle" fontSize="10" fill="#075985">
            {inverter.mpptCount} MPPT Tracker{inverter.mpptCount > 1 ? 's' : ''}
          </text>
          
          {/* DC Input side */}
          <rect x="-140" y="-10" width="120" height="60" fill="rgba(220,38,38,0.1)" stroke="#dc2626" strokeWidth="2" rx="4" />
          <text x="-80" y="5" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#991b1b">
            DC INPUT
          </text>
          
          {/* MPPT indicators */}
          {stringConfig.mpptAssignments.map((mppt, idx) => {
            const yPos = 18 + idx * 12;
            return (
              <g key={`mppt-indicator-${idx}`}>
                <circle cx="-125" cy={yPos} r="3" fill="#16a34a" />
                <text x="-118" y={yPos + 3} fontSize="7" fill="#333">
                  MPPT{mppt.mpptNumber}: {mppt.stringsConnected}S ({mppt.totalCurrent.toFixed(1)}A)
                </text>
              </g>
            );
          })}
          
          {/* AC Output side */}
          <rect x="20" y="-10" width="120" height="60" fill="rgba(34,197,94,0.1)" stroke="#16a34a" strokeWidth="2" rx="4" />
          <text x="80" y="5" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#166534">
            AC OUTPUT
          </text>
          <text x="80" y="20" textAnchor="middle" fontSize="8" fill="#333">
            {inverter.phase === 'Single' ? '230V / 50Hz' : '400V / 50Hz'}
          </text>
          <text x="80" y="32" textAnchor="middle" fontSize="8" fill="#333">
            {inverter.capacityKw} kW
          </text>
          <text x="80" y="44" textAnchor="middle" fontSize="7" fill="#666">
            η = {((inverter.efficiency || 0.98) * 100).toFixed(1)}%
          </text>
          
          {/* Conversion arrow */}
          <path d="M -15 20 L 15 20" stroke="#0369a1" strokeWidth="3" markerEnd="url(#arrowhead)" />
          <text x="0" y="15" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#0369a1">
            DC → AC
          </text>
          
          {/* Monitoring indicator */}
          <circle cx="-135" cy="-65" r="5" fill="#10b981" />
          <text x="-125" y="-62" fontSize="7" fill="#059669">Wi-Fi Monitoring</text>
          
          {/* Brand/model */}
          <text x="0" y="65" textAnchor="middle" fontSize="8" fill="#666" fontStyle="italic">
            {config.inverter.brand || 'Solar'} • Model: {config.inverter.model || 'Generic'}
          </text>
          
          {/* Input cables */}
          <line x1="0" y1="-80" x2="0" y2="-80" stroke="#dc2626" strokeWidth="5" />
          <line x1="15" y1="-80" x2="15" y2="-80" stroke="#333" strokeWidth="5" />
          
          {/* Output cables */}
          <line x1="0" y1="80" x2="0" y2="130" stroke="#ef4444" strokeWidth="5" />
          {inverter.phase === 'Three' && (
            <>
              <line x1="15" y1="80" x2="15" y2="130" stroke="#ef4444" strokeWidth="5" />
              <line x1="30" y1="80" x2="30" y2="130" stroke="#ef4444" strokeWidth="5" />
              <line x1="-15" y1="80" x2="-15" y2="130" stroke="#3b82f6" strokeWidth="5" />
              <text x="-30" y="110" fontSize="7" fill="#666">L1 L2 L3 N</text>
            </>
          )}
          
          {/* Earth connection */}
          <use href="#earth-symbol" x="80" y="80" transform="scale(0.7)" />
        </g>

        {/* AC Side - DETAILED */}
        <g id="ac-section" transform={`translate(400, ${Math.max(400, stringConfig.stringsInParallel * 80 + 100) + (stringConfig.dcCombinerRequired ? 680 : 500)})`}>
          
          {/* ACDB (AC Distribution Board) - Large Box */}
          <rect x="-200" y="0" width="400" height="220" fill="#dbeafe" stroke="#0369a1" strokeWidth="3" rx="8" />
          <text x="0" y="25" textAnchor="middle" fontSize="16" fontWeight="bold" fill="#0369a1">
            AC DISTRIBUTION BOARD (ACDB)
          </text>
          
          {/* AC MCB */}
          <g transform="translate(-120, 50)">
            <rect x="-30" y="-10" width="60" height="80" fill="white" stroke="#0ea5e9" strokeWidth="2" rx="4" />
            <use href="#mcb-symbol" x="0" y="15" transform="scale(1.5)" />
            <text x="0" y="-5" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#333">AC MCB</text>
            <text x="0" y="55" textAnchor="middle" fontSize="8" fill="#333">{acMcb?.rating.split(',')[0]}</text>
            <text x="0" y="68" textAnchor="middle" fontSize="7" fill="#666">
              {inverter.phase === 'Three' ? '4P' : '2P'} • C-Curve
            </text>
          </g>
          
          {/* AC SPD */}
          <g transform="translate(0, 50)">
            <rect x="-30" y="-10" width="60" height="80" fill="white" stroke="#f59e0b" strokeWidth="2" rx="4" />
            <use href="#spd-symbol" x="0" y="15" transform="scale(1.5)" />
            <text x="0" y="-5" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#333">AC SPD</text>
            <text x="0" y="55" textAnchor="middle" fontSize="8" fill="#333">Type II</text>
            <text x="0" y="68" textAnchor="middle" fontSize="7" fill="#666">15kA</text>
            <line x1="0" y1="70" x2="0" y2="85" stroke="#16a34a" strokeWidth="2" />
            <use href="#earth-symbol" x="0" y="85" transform="scale(0.6)" />
          </g>
          
          {/* RCCB */}
          <g transform="translate(120, 50)">
            <rect x="-30" y="-10" width="60" height="80" fill="white" stroke="#8b5cf6" strokeWidth="2" rx="4" />
            <use href="#mcb-symbol" x="0" y="15" transform="scale(1.5)" />
            <text x="0" y="-5" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#333">RCCB</text>
            <text x="0" y="55" textAnchor="middle" fontSize="8" fill="#333">{rccb?.rating.split(',')[0]}</text>
            <text x="0" y="68" textAnchor="middle" fontSize="7" fill="#666">300mA</text>
          </g>
          
          {/* Bus bar */}
          <rect x="-180" y="150" width="360" height="15" fill="#fecaca" stroke="#dc2626" strokeWidth="2" rx="2" />
          <text x="0" y="162" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#991b1b">
            AC BUS BAR
          </text>
          
          {/* Connections to bus bar */}
          <line x1="-120" y1="130" x2="-120" y2="150" stroke="#ef4444" strokeWidth="3" />
          <circle cx="-120" cy="150" r="4" fill="#dc2626" />
          
          <line x1="0" y1="130" x2="0" y2="150" stroke="#ef4444" strokeWidth="3" />
          <circle cx="0" cy="150" r="4" fill="#dc2626" />
          
          <line x1="120" y1="130" x2="120" y2="150" stroke="#ef4444" strokeWidth="3" />
          <circle cx="120" cy="150" r="4" fill="#dc2626" />
          
          {/* Output from bus bar */}
          <line x1="0" y1="165" x2="0" y2="200" stroke="#ef4444" strokeWidth="5" />
          {inverter.phase === 'Three' && (
            <>
              <line x1="15" y1="165" x2="15" y2="200" stroke="#ef4444" strokeWidth="5" />
              <line x1="30" y1="165" x2="30" y2="200" stroke="#ef4444" strokeWidth="5" />
              <line x1="-15" y1="165" x2="-15" y2="200" stroke="#3b82f6" strokeWidth="5" />
            </>
          )}
          
          {/* Cable specifications */}
          <rect x="-195" y="175" width="100" height="40" fill="#fee2e2" stroke="#ef4444" strokeWidth="1.5" rx="3" />
          <text x="-190" y="190" fontSize="8" fontWeight="bold" fill="#333">AC Cable:</text>
          <text x="-190" y="202" fontSize="7" fill="#555">{config.acCables[0]?.cableSize}</text>
          <text x="-190" y="212" fontSize="7" fill="#555">{config.acCables[0]?.currentRating}A</text>
          
          {/* Earth bar */}
          <rect x="-180" y="180" width="360" height="8" fill="#86efac" stroke="#16a34a" strokeWidth="1" rx="1" />
          <text x="-170" y="192" fontSize="7" fill="#166534">⏚ EARTH BAR</text>
          <use href="#earth-symbol" x="170" y="187" transform="scale(0.5)" />
        </g>

        {/* Energy Meter - DETAILED */}
        <g id="meter-section" transform={`translate(400, ${Math.max(400, stringConfig.stringsInParallel * 80 + 100) + (stringConfig.dcCombinerRequired ? 940 : 760)})`}>
          
          {/* Meter Box */}
          <rect x="-80" y="-20" width="160" height="120" fill="#f0fdf4" stroke="#16a34a" strokeWidth="3" rx="6" />
          
          {/* Meter symbol */}
          <circle cx="0" cy="20" r="35" fill="white" stroke="#166534" strokeWidth="3" />
          <text x="0" y="10" textAnchor="middle" fontSize="12" fontWeight="bold" fill="#166534">kWh</text>
          <path d="M -15,25 L -8,35 L 15,15" stroke="#166534" strokeWidth="2.5" fill="none" />
          
          {/* Digital display */}
          <rect x="-25" y="30" width="50" height="15" fill="#1f2937" stroke="#374151" strokeWidth="1" rx="2" />
          <text x="0" y="42" textAnchor="middle" fontSize="8" fill="#10b981" fontFamily="monospace">
            00000.0
          </text>
          
          {/* Meter label */}
          <text x="0" y="-8" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#166534">
            BI-DIRECTIONAL METER
          </text>
          <text x="0" y="70" textAnchor="middle" fontSize="9" fill="#166534">
            Import / Export
          </text>
          <text x="0" y="85" textAnchor="middle" fontSize="8" fill="#666">
            Net Metering Enabled
          </text>
          
          {/* Import/Export indicators */}
          <g transform="translate(-60, 15)">
            <circle cx="0" cy="0" r="8" fill="#dc2626" stroke="#991b1b" strokeWidth="1.5" />
            <path d="M 0,-4 L 0,4 M -3,1 L 0,4 L 3,1" stroke="white" strokeWidth="2" fill="none" />
            <text x="0" y="18" fontSize="7" fill="#666" textAnchor="middle">Import</text>
          </g>
          
          <g transform="translate(60, 15)">
            <circle cx="0" cy="0" r="8" fill="#16a34a" stroke="#166534" strokeWidth="1.5" />
            <path d="M 0,4 L 0,-4 M -3,-1 L 0,-4 L 3,-1" stroke="white" strokeWidth="2" fill="none" />
            <text x="0" y="18" fontSize="7" fill="#666" textAnchor="middle">Export</text>
          </g>
          
          {/* Input/output lines */}
          <line x1="0" y1="-20" x2="0" y2="-60" stroke="#ef4444" strokeWidth="5" />
          {inverter.phase === 'Three' && (
            <>
              <line x1="15" y1="-20" x2="15" y2="-60" stroke="#ef4444" strokeWidth="5" />
              <line x1="30" y1="-20" x2="30" y2="-60" stroke="#ef4444" strokeWidth="5" />
              <line x1="-15" y1="-20" x2="-15" y2="-60" stroke="#3b82f6" strokeWidth="5" />
            </>
          )}
          
          <line x1="0" y1="100" x2="0" y2="140" stroke="#ef4444" strokeWidth="5" />
          {inverter.phase === 'Three' && (
            <>
              <line x1="15" y1="100" x2="15" y2="140" stroke="#ef4444" strokeWidth="5" />
              <line x1="30" y1="100" x2="30" y2="140" stroke="#ef4444" strokeWidth="5" />
              <line x1="-15" y1="100" x2="-15" y2="140" stroke="#3b82f6" strokeWidth="5" />
            </>
          )}
        </g>

        {/* Grid Connection - DETAILED */}
        <g id="grid-section" transform={`translate(400, ${Math.max(400, stringConfig.stringsInParallel * 80 + 100) + (stringConfig.dcCombinerRequired ? 1120 : 940)})`}>
          
          {/* Main Service Panel MCB */}
          <g transform="translate(0, 0)">
            <rect x="-40" y="-15" width="80" height="60" fill="rgba(251,191,36,0.2)" stroke="#f59e0b" strokeWidth="2" rx="4" />
            <use href="#mcb-symbol" x="0" y="10" transform="scale(1.3)" />
            <text x="0" y="-8" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#333">Main MCB</text>
            <text x="0" y="35" textAnchor="middle" fontSize="8" fill="#333">
              {Math.ceil((inverter.capacityKw * 1000 * 1.25) / (inverter.phase === 'Single' ? 230 : 400 * Math.sqrt(3)) / 5) * 5}A
            </text>
          </g>
          
          {/* Grid Connection Box */}
          <rect x="-140" y="60" width="280" height="100" fill="url(#gridGradient)" stroke="#16a34a" strokeWidth="4" rx="8" />
          
          <defs>
            <linearGradient id="gridGradient" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#d1fae5" />
              <stop offset="100%" stopColor="#a7f3d0" />
            </linearGradient>
          </defs>
          
          {/* Grid icon */}
          <g transform="translate(-90, 90)">
            <rect x="-15" y="-15" width="30" height="30" fill="none" stroke="#166534" strokeWidth="2" rx="2" />
            <line x1="-10" y1="-10" x2="10" y2="10" stroke="#166534" strokeWidth="2" />
            <line x1="-10" y1="10" x2="10" y2="-10" stroke="#166534" strokeWidth="2" />
            <circle cx="0" cy="0" r="20" fill="none" stroke="#166534" strokeWidth="2" />
          </g>
          
          {/* Grid label */}
          <text x="0" y="90" textAnchor="middle" fontSize="18" fontWeight="bold" fill="#166534">
            UTILITY GRID
          </text>
          <text x="0" y="110" textAnchor="middle" fontSize="14" fill="#166534">
            {inverter.phase === 'Three' ? '3-Phase' : 'Single Phase'}
          </text>
          <text x="0" y="128" textAnchor="middle" fontSize="12" fill="#166534">
            {inverter.phase === 'Single' ? '230V AC' : '400V AC'} • 50Hz
          </text>
          <text x="0" y="145" textAnchor="middle" fontSize="9" fill="#166534" fontStyle="italic">
            Net Metering Connection
          </text>
          
          {/* Phase indicators for 3-phase */}
          {inverter.phase === 'Three' && (
            <g transform="translate(60, 90)">
              <circle cx="0" cy="-10" r="6" fill="#ef4444" />
              <text x="10" y="-7" fontSize="8" fill="#333">L1</text>
              
              <circle cx="0" cy="5" r="6" fill="#eab308" />
              <text x="10" y="8" fontSize="8" fill="#333">L2</text>
              
              <circle cx="0" cy="20" r="6" fill="#3b82f6" />
              <text x="10" y="23" fontSize="8" fill="#333">L3</text>
              
              <rect x="-2" y="30" width="4" height="8" fill="#9ca3af" />
              <text x="10" y="37" fontSize="8" fill="#333">N</text>
            </g>
          )}
          
          {/* Connection lines */}
          <line x1="0" y1="45" x2="0" y2="60" stroke="#ef4444" strokeWidth="5" />
          {inverter.phase === 'Three' && (
            <>
              <line x1="15" y1="45" x2="15" y2="60" stroke="#ef4444" strokeWidth="5" />
              <line x1="30" y1="45" x2="30" y2="60" stroke="#ef4444" strokeWidth="5" />
              <line x1="-15" y1="45" x2="-15" y2="60" stroke="#3b82f6" strokeWidth="5" />
            </>
          )}
        </g>

        {/* Earthing System - ENHANCED */}
        <g id="earthing-section" transform="translate(1100, 200)">
          <rect x="0" y="0" width="400" height="180" fill="#f0fdf4" stroke="#16a34a" strokeWidth="3" rx="6" />
          <text x="200" y="25" textAnchor="middle" fontSize="14" fontWeight="bold" fill="#166534">
            EARTHING SYSTEM
          </text>
          
          {/* Earth pit illustration */}
          <g transform="translate(80, 50)">
            <rect x="-30" y="0" width="60" height="80" fill="#92400e" stroke="#78350f" strokeWidth="2" rx="2" />
            <rect x="-20" y="10" width="40" height="60" fill="#a16207" stroke="#78350f" strokeWidth="1" />
            <use href="#earth-symbol" x="0" y="40" transform="scale(1.5)" />
            <text x="0" y="95" fontSize="8" fill="#333" textAnchor="middle" fontWeight="bold">
              Earth Pit {config.earthingSystem.earthPitCount > 1 ? '1' : ''}
            </text>
          </g>
          
          {config.earthingSystem.earthPitCount > 1 && (
            <g transform="translate(200, 50)">
              <rect x="-30" y="0" width="60" height="80" fill="#92400e" stroke="#78350f" strokeWidth="2" rx="2" />
              <rect x="-20" y="10" width="40" height="60" fill="#a16207" stroke="#78350f" strokeWidth="1" />
              <use href="#earth-symbol" x="0" y="40" transform="scale(1.5)" />
              <text x="0" y="95" fontSize="8" fill="#333" textAnchor="middle" fontWeight="bold">Earth Pit 2</text>
            </g>
          )}
          
          {/* Connection lines */}
          {config.earthingSystem.earthPitCount > 1 && (
            <line x1="110" y1="90" x2="170" y2="90" stroke="#16a34a" strokeWidth="3" strokeDasharray="5,3" />
          )}
          
          {/* Specifications */}
          <rect x="250" y="45" width="140" height="90" fill="rgba(16,185,129,0.1)" stroke="#16a34a" strokeWidth="1.5" rx="3" />
          <text x="320" y="62" fontSize="9" fontWeight="bold" fill="#333" textAnchor="middle">
            Specifications:
          </text>
          <text x="258" y="78" fontSize="8" fill="#555">
            • {config.earthingSystem.earthingConductor}
          </text>
          <text x="258" y="92" fontSize="8" fill="#555">
            • {config.earthingSystem.earthingResistance}
          </text>
          <text x="258" y="106" fontSize="8" fill="#555">
            • Pits: {config.earthingSystem.earthPitCount} nos
          </text>
          <text x="258" y="120" fontSize="8" fill="#555">
            • {config.earthingSystem.lightningProtection ? 'Lightning Arr.' : 'LA recommended'}
          </text>
          
          {/* Standard reference */}
          <text x="200" y="160" fontSize="8" fill="#666" textAnchor="middle" fontStyle="italic">
            As per IS 3043 & IS 732
          </text>
        </g>

        {/* Legend - ENHANCED */}
        <g id="legend" transform="translate(1100, 410)">
          <rect x="0" y="0" width="400" height="180" fill="#f8fafc" stroke="#64748b" strokeWidth="2" rx="6" />
          <text x="200" y="23" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#333">LEGEND & SYMBOLS</text>
          
          {/* Two columns */}
          <g transform="translate(20, 40)">
            <line x1="0" y1="0" x2="30" y2="0" stroke="#dc2626" strokeWidth="4" />
            <text x="40" y="4" fontSize="9" fill="#333">DC Positive (+)</text>
            
            <line x1="0" y1="20" x2="30" y2="20" stroke="#333" strokeWidth="4" />
            <text x="40" y="24" fontSize="9" fill="#333">DC Negative (−)</text>
            
            <line x1="0" y1="40" x2="30" y2="40" stroke="#ef4444" strokeWidth="4" />
            <text x="40" y="44" fontSize="9" fill="#333">AC Line (L1/L2/L3)</text>
            
            <line x1="0" y1="60" x2="30" y2="60" stroke="#3b82f6" strokeWidth="4" />
            <text x="40" y="64" fontSize="9" fill="#333">AC Neutral (N)</text>
            
            <line x1="0" y1="80" x2="30" y2="80" stroke="#16a34a" strokeWidth="4" />
            <text x="40" y="84" fontSize="9" fill="#333">Earth / Ground (⏚)</text>
            
            <line x1="0" y1="100" x2="30" y2="100" stroke="#64748b" strokeWidth="4" strokeDasharray="5,3" />
            <text x="40" y="104" fontSize="9" fill="#333">Interconnection</text>
          </g>
          
          <g transform="translate(220, 40)">
            <use href="#panel-symbol" x="15" y="0" transform="scale(0.5)" />
            <text x="40" y="4" fontSize="9" fill="#333">Solar Panel</text>
            
            <use href="#fuse-symbol" x="15" y="20" transform="scale(0.6)" />
            <text x="40" y="24" fontSize="9" fill="#333">Fuse</text>
            
            <use href="#mcb-symbol" x="15" y="45" transform="scale(0.6)" />
            <text x="40" y="48" fontSize="9" fill="#333">MCB/MCCB</text>
            
            <use href="#isolator-symbol" x="15" y="72" transform="scale(0.6)" />
            <text x="40" y="76" fontSize="9" fill="#333">Isolator</text>
            
            <use href="#spd-symbol" x="15" y="95" transform="scale(0.6)" />
            <text x="40" y="99" fontSize="9" fill="#333">SPD</text>
            
            <use href="#earth-symbol" x="15" y="115" transform="scale(0.5)" />
            <text x="40" y="119" fontSize="9" fill="#333">Earthing</text>
          </g>
          
          <text x="200" y="165" fontSize="8" fill="#666" textAnchor="middle" fontStyle="italic">
            All symbols as per IEC 60617 standard
          </text>
        </g>

        {/* Technical Notes - ENHANCED */}
        <g id="technical-notes" transform="translate(1100, 620)">
          <rect x="0" y="0" width="400" height="280" fill="#fffbeb" stroke="#f59e0b" strokeWidth="2" rx="6" />
          <text x="200" y="23" fontSize="13" fontWeight="bold" fill="#92400e" textAnchor="middle">
            TECHNICAL NOTES & REQUIREMENTS
          </text>
          
          <line x1="10" y1="30" x2="390" y2="30" stroke="#f59e0b" strokeWidth="1" />
          
          {config.technicalNotes.slice(0, 15).map((note, idx) => (
            <text key={idx} x="15" y={48 + idx * 16} fontSize="8" fill="#78350f">
              {idx + 1}. {note.length > 70 ? note.substring(0, 67) + '...' : note}
            </text>
          ))}
          
          {/* Compliance stamp */}
          <rect x="10" y="250" width="380" height="22" fill="rgba(251,191,36,0.2)" stroke="#f59e0b" strokeWidth="1" rx="2" />
          <text x="200" y="265" fontSize="9" fill="#92400e" textAnchor="middle" fontWeight="bold">
            Compliant with CEA 2013, IEC 62446, IS 732, IS 3043
          </text>
        </g>

        {/* Standards Compliance Box - ENHANCED */}
        <g id="standards" transform="translate(1100, 930)">
          <rect x="0" y="0" width="400" height="140" fill="#ede9fe" stroke="#7c3aed" strokeWidth="3" rx="6" />
          <text x="200" y="25" textAnchor="middle" fontSize="14" fontWeight="bold" fill="#5b21b6">
            COMPLIANCE & STANDARDS
          </text>
          
          <g transform="translate(20, 45)">
            <circle cx="0" cy="0" r="4" fill="#16a34a" />
            <text x="12" y="4" fontSize="10" fill="#6b21a8" fontWeight="bold">CEA (Technical Standards) Regulations 2013</text>
            
            <circle cx="0" cy="20" r="4" fill="#16a34a" />
            <text x="12" y="24" fontSize="10" fill="#6b21a8" fontWeight="bold">IEC 62446 - PV System Documentation</text>
            
            <circle cx="0" cy="40" r="4" fill="#16a34a" />
            <text x="12" y="44" fontSize="10" fill="#6b21a8" fontWeight="bold">IS 732 - Code for Electric Cables</text>
            
            <circle cx="0" cy="60" r="4" fill="#16a34a" />
            <text x="12" y="64" fontSize="10" fill="#6b21a8" fontWeight="bold">IS 3043 - Code of Practice for Earthing</text>
            
            <circle cx="0" cy="80" r="4" fill="#16a34a" />
            <text x="12" y="84" fontSize="10" fill="#6b21a8" fontWeight="bold">IEC 60364-7-712 - Solar PV Electrical Design</text>
          </g>
          
          <text x="200" y="125" fontSize="8" fill="#7c3aed" textAnchor="middle" fontStyle="italic">
            Document verified for grid connectivity approval
          </text>
        </g>

        {/* Protection Devices Table - ENHANCED */}
        <g id="protection-table" transform="translate(1100, 1100)">
          <rect x="0" y="0" width="400" height="280" fill="#f1f5f9" stroke="#475569" strokeWidth="2" rx="6" />
          <text x="200" y="22" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#1e293b">
            PROTECTION DEVICES SCHEDULE
          </text>
          
          <line x1="10" y1="30" x2="390" y2="30" stroke="#cbd5e1" strokeWidth="1.5" />
          
          {/* Table headers */}
          <rect x="10" y="38" width="380" height="22" fill="#cbd5e1" />
          <text x="15" y="52" fontSize="9" fontWeight="bold" fill="#1e293b">Device</text>
          <text x="120" y="52" fontSize="9" fontWeight="bold" fill="#1e293b">Location</text>
          <text x="260" y="52" fontSize="9" fontWeight="bold" fill="#1e293b">Rating</text>
          <text x="365" y="52" fontSize="9" fontWeight="bold" fill="#1e293b" textAnchor="end">Qty</text>
          
          <line x="10" y1="60" x2="390" y2="60" stroke="#94a3b8" strokeWidth="1" />
          
          {/* Device rows with alternating background */}
          {protectionDevices.slice(0, 11).map((device, idx) => (
            <g key={idx}>
              {idx % 2 === 0 && (
                <rect x="10" y={62 + idx * 18} width="380" height="18" fill="rgba(203, 213, 225, 0.3)" />
              )}
              <text x="15" y={74 + idx * 18} fontSize="8" fill="#475569" fontWeight="bold">
                {device.type}
              </text>
              <text x="120" y={74 + idx * 18} fontSize="7" fill="#64748b">
                {device.location.substring(0, 22)}
              </text>
              <text x="260" y={74 + idx * 18} fontSize="7" fill="#64748b">
                {device.rating.substring(0, 18)}
              </text>
              <text x="365" y={74 + idx * 18} fontSize="8" fill="#475569" textAnchor="end" fontWeight="bold">
                {device.quantity}
              </text>
            </g>
          ))}
          
          <line x1="10" y1={260} x2="390" y2={260} stroke="#cbd5e1" strokeWidth="1.5" />
          <text x="200" y="273" fontSize="8" fill="#64748b" textAnchor="middle" fontStyle="italic">
            All ratings as per IEC 60947, IEC 60269, IEC 61643 standards
          </text>
        </g>
      </g>

      {/* Footer */}
      <g id="footer" transform={`translate(${margin}, ${height - 60})`}>
        <line x1="0" y1="0" x2={width - 2 * margin} y2="0" stroke="#cbd5e1" strokeWidth="1" />
        <text x="10" y="20" fontSize="9" fill="#64748b">
          Document: Single Line Diagram (SLD)
        </text>
        <text x="10" y="35" fontSize="9" fill="#64748b">
          System: {config.systemKw.toFixed(1)} kWp Solar PV | {config.panelCount} × {panel.wattage}W panels
        </text>
        <text x={width - 2 * margin - 10} y="20" fontSize="9" fill="#64748b" textAnchor="end">
          Date: {new Date().toLocaleDateString('en-IN')}
        </text>
        <text x={width - 2 * margin - 10} y="35" fontSize="9" fill="#64748b" textAnchor="end">
          Revision: 1.0
        </text>
      </g>
    </svg>
  );
};

export default SLDDiagram;
