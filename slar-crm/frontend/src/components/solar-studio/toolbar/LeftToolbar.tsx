// =============================================================================
// Left Toolbar — 10 Tools with Sub-menus
// =============================================================================

import { useState } from 'react';
import { useDesignStore } from '../store/designStore';
import type { ToolType } from '../store/types';
import { 
  MousePointer2, Box, Layers, Grid, Cpu, Shuffle, Cable, 
  Sun, SunDim, Ruler, Crosshair, MessageSquare,
  Hexagon, Triangle, Edit3, PenTool,
  Circle, Square, GripHorizontal, MoreHorizontal, Menu, List, TreePine, 
  Database, Satellite, Factory, Building, Droplet, ArrowUpToLine, HelpCircle, Wind,
  Plus, Minus, PlusSquare
} from 'lucide-react';
import WireSizeCalculatorModal from '../panels/WireSizeCalculatorModal';

interface ToolDef {
  id: string;
  icon: React.ReactNode;
  label: string;
  tool?: ToolType;
  sub?: { icon: React.ReactNode; label: string; tool: ToolType; shortcut?: string }[];
}

const TOOLS: (ToolDef | 'divider')[] = [
  { id: 'select', icon: <MousePointer2 size={18} strokeWidth={1.5} />, label: 'Select', tool: 'select' },
  {
    id: 'roof', icon: <Box size={18} strokeWidth={1.5} />, label: 'Roof',
    sub: [
      { icon: <Hexagon size={14} />, label: 'Flat Roof', tool: 'model_flat', shortcut: 'P' },
      { icon: <Triangle size={14} />, label: 'Pitched Roof', tool: 'model_pitch', shortcut: 'R' },
      { icon: <Edit3 size={14} />, label: 'Draw Face', tool: 'model_draw', shortcut: 'Shift + F' },
      { icon: <PenTool size={14} />, label: 'Pen Tool', tool: 'model_draw', shortcut: 'Shift + A' }, // Assuming Pen Tool maps to drawing
    ],
  },
  {
    id: 'obstruction', icon: <Layers size={18} strokeWidth={1.5} />, label: 'Obstruction',
    sub: [
      { icon: <Circle size={14} />, label: 'Cylinder', tool: 'obstruction_cylinder' },
      { icon: <Hexagon size={14} />, label: 'Polygon', tool: 'obstruction_polygon' },
      { icon: <Square size={14} />, label: 'Rectangle', tool: 'obstruction_rectangle' },
      { icon: <GripHorizontal size={14} />, label: 'Safety Line', tool: 'obstruction_safety_line' },
      { icon: <MoreHorizontal size={14} />, label: 'Property Line', tool: 'obstruction_property_line' },
      { icon: <Menu size={14} />, label: 'Handrail', tool: 'obstruction_handrail' },
      { icon: <List size={14} />, label: 'Walkway', tool: 'obstruction_walkway' },
    ],
  },
  {
    id: 'site_objects', icon: <TreePine size={18} strokeWidth={1.5} />, label: 'Site Objects',
    sub: [
      { icon: <TreePine size={14} />, label: 'Tree', tool: 'obstruction_tree' },
      { icon: <Database size={14} />, label: 'Tank', tool: 'obstruction_tank' },
      { icon: <Satellite size={14} />, label: 'Dish', tool: 'obstruction_dish' },
      { icon: <Factory size={14} />, label: 'Chimney', tool: 'obstruction_chimney' },
      { icon: <Building size={14} />, label: 'Building', tool: 'obstruction_building' },
      { icon: <Droplet size={14} />, label: 'Solar WH', tool: 'obstruction_solar_wh' },
      { icon: <List size={14} />, label: 'Ladder', tool: 'obstruction_ladder' },
      { icon: <Wind size={14} />, label: 'Windmill', tool: 'obstruction_windmill' },
      { icon: <ArrowUpToLine size={14} />, label: 'Elevated', tool: 'obstruction_elevated' },
      { icon: <HelpCircle size={14} />, label: 'Other', tool: 'obstruction_other' },
    ],
  },
  {
    id: 'module', icon: <Grid size={18} strokeWidth={1.5} />, label: 'Module',
    sub: [
      { icon: <Plus size={14} />, label: 'Add Module', tool: 'module_add' },
      { icon: <Minus size={14} />, label: 'Delete Module', tool: 'module_delete' },
      { icon: <PlusSquare size={14} />, label: 'Add/Delete Toggle', tool: 'module_toggle' },
    ],
  },
  { id: 'inverter', icon: <Cpu size={18} strokeWidth={1.5} />, label: 'Inverter', tool: 'component_inverter' },
  { id: 'stringing', icon: <Shuffle size={18} strokeWidth={1.5} />, label: 'Auto Stringing', tool: 'autostring' as any },
  { id: 'wire_size', icon: <Cable size={18} strokeWidth={1.5} />, label: 'Wire Size Calculator', tool: 'wire_size' },
  { id: 'irradiance_map', icon: <Sun size={18} strokeWidth={1.5} />, label: 'Irradiance Map', tool: 'irradiance_map' },
  { id: 'solar_access', icon: <SunDim size={18} strokeWidth={1.5} />, label: 'Solar Access', tool: 'solar_access' },
  { id: 'dimension', icon: <Ruler size={18} strokeWidth={1.5} />, label: 'Dimension', tool: 'dimension' },
  { id: 'lasso', icon: <Crosshair size={18} strokeWidth={1.5} />, label: 'Lasso Tool', tool: 'lasso' },
  { id: 'text', icon: <MessageSquare size={18} strokeWidth={1.5} />, label: 'Text Box', tool: 'text_block' },
];

export default function LeftToolbar() {
  const { activeTool, setActiveTool, showIrradianceMap, setShowIrradianceMap, solarAccessRun, setSolarAccessRun } = useDesignStore();
  const [openSub, setOpenSub] = useState<string | null>(null);
  const [hoveredTool, setHoveredTool] = useState<string | null>(null);
  const [isWireSizeModalOpen, setIsWireSizeModalOpen] = useState(false);

  const handleClick = (tool: ToolDef) => {
    if (tool.sub) {
      setOpenSub(openSub === tool.id ? null : tool.id);
    } else if (tool.id === 'stringing') {
      useDesignStore.getState().autoStringModules();
    } else if (tool.id === 'wire_size') {
      setIsWireSizeModalOpen(true);
    } else if (tool.tool) {
      setActiveTool(tool.tool);
      setOpenSub(null);
    }
  };

  const handleSubClick = (subTool: ToolType) => {
    // Handle special analysis tools
    if (subTool === 'irradiance_map') {
      setShowIrradianceMap(!showIrradianceMap);
      setOpenSub(null);
      return;
    }
    if (subTool === 'solar_access') {
      setSolarAccessRun(!solarAccessRun);
      setOpenSub(null);
      return;
    }
    
    setActiveTool(subTool);
    setOpenSub(null);
  };

  const isActive = (tool: ToolDef) => {
    if (tool.tool && tool.tool === activeTool) return true;
    if (tool.sub) {
      // Check if any sub-tool is active
      if (tool.sub.some(s => s.tool === activeTool)) return true;
      // Check for special analysis tools
      if (tool.id === 'analysis') {
        return showIrradianceMap || solarAccessRun;
      }
    }
    return false;
  };

  const isSubActive = (subTool: ToolType) => {
    if (subTool === 'irradiance_map') return showIrradianceMap;
    if (subTool === 'solar_access') return solarAccessRun;
    return activeTool === subTool;
  };

  return (
    <div className="studio-left-toolbar">
      {TOOLS.map((item, idx) => {
        if (item === 'divider') return <div key={`d-${idx}`} className="tool-divider" />;
        const tool = item as ToolDef;
        return (
          <div key={tool.id} style={{ position: 'relative' }}>
            <button
              className={`tool-btn ${isActive(tool) ? 'active' : ''}`}
              onClick={() => handleClick(tool)}
              onMouseEnter={() => setHoveredTool(tool.id)}
              onMouseLeave={() => setHoveredTool(null)}
              title={tool.label}
            >
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {tool.icon}
              </span>
            </button>

            {hoveredTool === tool.id && !openSub && (
              <div className="tool-tooltip">{tool.label}</div>
            )}

            {openSub === tool.id && tool.sub && (
              <div className="tool-submenu">
                {tool.sub.map(s => (
                  <button
                    key={s.tool}
                    className={`tool-submenu-item ${isSubActive(s.tool) ? 'active' : ''}`}
                    onClick={() => handleSubClick(s.tool)}
                    style={isSubActive(s.tool) ? { background: 'rgba(59, 130, 246, 0.15)', color: '#60a5fa' } : {}}
                  >
                    <span style={{ display: 'flex', alignItems: 'center' }}>{s.icon}</span>
                    <span style={{ flex: 1, textAlign: 'left', marginLeft: 8 }}>{s.label}</span>
                    {s.shortcut && <span style={{ fontSize: 10, color: '#9ca3af', marginLeft: 12 }}>({s.shortcut})</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* Wire Size Calculator Modal */}
      <WireSizeCalculatorModal
        isOpen={isWireSizeModalOpen}
        onClose={() => setIsWireSizeModalOpen(false)}
      />
    </div>
  );
}
