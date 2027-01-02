// =============================================================================
// Left Toolbar — Tools with sub-menus
// =============================================================================

import { useStudioStore } from '../hooks/useStudioStore';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ToolType } from '../store/types';
import { 
  MousePointer2, Box, Layers, Grid, Cpu, Shuffle, Cable, 
  Sun, SunDim, Ruler, Crosshair, MessageSquare,
  Hexagon, Triangle, Edit3, Car, Bike,
  Circle, Square, GripHorizontal, MoreHorizontal, Menu, List, TreePine, 
  Database, Satellite, Factory, Building, Droplet, ArrowUpToLine, HelpCircle,
  Plus, Minus, PlusSquare, Navigation, DoorOpen, DoorClosed, AppWindow, Lightbulb
} from 'lucide-react';
import WireSizeCalculatorModal from '../panels/WireSizeCalculatorModal';

interface ToolDef {
  id: string;
  icon: React.ReactNode;
  label: string;
  help: string;
  tool?: ToolType;
  sub?: { icon: React.ReactNode; label: string; tool: ToolType; shortcut?: string }[];
}

const TOOLS: (ToolDef | 'divider')[] = [
  { id: 'select', icon: <MousePointer2 size={18} strokeWidth={1.5} />, label: 'Select', help: 'Pick or move things. Drag the map to look around.', tool: 'select' },
  {
    id: 'roof', icon: <Box size={18} strokeWidth={1.5} />, label: 'Roof', help: 'Draw a roof, ground area or carport',
    sub: [
      { icon: <Hexagon size={14} />, label: 'Flat Roof', tool: 'model_flat', shortcut: 'P' },
      { icon: <Triangle size={14} />, label: 'Sloped Roof', tool: 'model_pitch', shortcut: 'R' },
      { icon: <Square size={14} />, label: 'Ground', tool: 'model_ground', shortcut: 'G' },
      { icon: <Edit3 size={14} />, label: 'Any Shape', tool: 'model_draw', shortcut: 'Shift + F' },
      { icon: <Car size={14} />, label: 'Carport', tool: 'model_carport', shortcut: 'C' },
      { icon: <Bike size={14} />, label: 'Bike Shelter', tool: 'model_bike_shelter', shortcut: 'B' },
    ],
  },
  {
    id: 'obstruction', icon: <Layers size={18} strokeWidth={1.5} />, label: 'Obstacles', help: 'Mark what panels must stay clear of',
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
    id: 'site_objects', icon: <TreePine size={18} strokeWidth={1.5} />, label: 'Objects', help: 'Trees, tanks, buildings and other things that cast shade',
    sub: [
      { icon: <TreePine size={14} />, label: 'Tree', tool: 'obstruction_tree' },
      { icon: <Database size={14} />, label: 'Tank', tool: 'obstruction_tank' },
      { icon: <Satellite size={14} />, label: 'Dish', tool: 'obstruction_dish' },
      { icon: <Factory size={14} />, label: 'Chimney', tool: 'obstruction_chimney' },
      { icon: <Building size={14} />, label: 'Building', tool: 'obstruction_building' },
      { icon: <Navigation size={14} />, label: 'Road', tool: 'obstruction_road' },
      { icon: <DoorOpen size={14} />, label: 'Fence', tool: 'obstruction_gate' },
      { icon: <DoorClosed size={14} />, label: 'Door', tool: 'obstruction_door' },
      { icon: <AppWindow size={14} />, label: 'Window', tool: 'obstruction_window' },
      { icon: <Lightbulb size={14} />, label: 'Street Light', tool: 'obstruction_light' },
      { icon: <Droplet size={14} />, label: 'Solar Water Heater', tool: 'obstruction_solar_wh' },
      { icon: <List size={14} />, label: 'Ladder', tool: 'obstruction_ladder' },
      { icon: <Car size={14} />, label: 'Car (EV/SUV)', tool: 'obstruction_car' },
      { icon: <Bike size={14} />, label: 'Motorcycle', tool: 'obstruction_motorcycle' },
      { icon: <ArrowUpToLine size={14} />, label: 'Raised Platform', tool: 'obstruction_elevated' },
      { icon: <HelpCircle size={14} />, label: 'Other', tool: 'obstruction_other' },
    ],
  },
  {
    id: 'module', icon: <Grid size={18} strokeWidth={1.5} />, label: 'Panels', help: 'Add or remove single panels',
    sub: [
      { icon: <Plus size={14} />, label: 'Add a panel', tool: 'module_add' },
      { icon: <Minus size={14} />, label: 'Remove a panel', tool: 'module_delete' },
      { icon: <PlusSquare size={14} />, label: 'Add or remove', tool: 'module_toggle' },
      { icon: <Grid size={14} />, label: 'Add a table of panels', tool: 'add_table' },
    ],
  },
  'divider',
  { id: 'inverter', icon: <Cpu size={18} strokeWidth={1.5} />, label: 'Inverter', help: 'Place an inverter yourself', tool: 'component_inverter' },
  { id: 'stringing', icon: <Shuffle size={18} strokeWidth={1.5} />, label: 'Auto wire', help: 'Pick inverters and join the panels into strings' },
  { id: 'wire_size', icon: <Cable size={18} strokeWidth={1.5} />, label: 'Cable size', help: 'Work out the right cable thickness', tool: 'wire_size' },
  'divider',
  {
    id: 'irradiance_map',
    icon: <Sun size={18} strokeWidth={1.5} />,
    label: 'Sun map', help: 'Show or hide how sunny each part of the roof is'
  },
  {
    id: 'solar_access',
    icon: <SunDim size={18} strokeWidth={1.5} />,
    label: 'Shading', help: 'Show or hide how much sun each panel gets'
  },
  'divider',
  { id: 'dimension', icon: <Ruler size={18} strokeWidth={1.5} />, label: 'Measure', help: 'Measure a distance', tool: 'dimension' },
  { id: 'lasso', icon: <Crosshair size={18} strokeWidth={1.5} />, label: 'Select area', help: 'Drag a box around panels to select them', tool: 'lasso' },
  { id: 'text', icon: <MessageSquare size={18} strokeWidth={1.5} />, label: 'Note', help: 'Write a note on the drawing', tool: 'text_block' },
];

export default function LeftToolbar({ onOpenAutoString }: { onOpenAutoString: () => void }) {
  const store = useStudioStore();
  const { activeTool, showIrradianceMap, solarAccessRun } = store;
  const [openSub, setOpenSub] = useState<string | null>(null);
  // On a phone the menu hangs off the drawer, so it has to go when the drawer does
  useEffect(() => { setOpenSub(null); }, [store.mobileDrawer]);
  const [isWireSizeModalOpen, setIsWireSizeModalOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);

  // Beside its button, but never past the bottom of the screen
  useLayoutEffect(() => {
    const bar = barRef.current, menu = submenuRef.current;
    const button = bar?.querySelector<HTMLElement>(`[data-tool="${openSub}"]`);
    if (!bar || !menu || !button) return;
    const top = button.getBoundingClientRect().top - bar.getBoundingClientRect().top;
    menu.style.top = `${Math.max(6, Math.min(top, bar.clientHeight - menu.offsetHeight - 6))}px`;
  }, [openSub]);

  useEffect(() => {
    if (!openSub) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !barRef.current?.contains(e.target as Node)) setOpenSub(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [openSub]);

  /** Drawing happens on the 2D layout. */
  const pick = (tool: ToolType) => {
    if (tool !== 'select' && store.viewMode !== '2d') store.setViewMode('2d');
    store.setActiveTool(tool);
    store.setMobileDrawer(null);
  };

  const analyseIfNeeded = () => {
    if (Object.keys(store.solarAccess).length === 0 || store.solarAccessStale) void store.runSolarAnalysis();
  };

  const handleClick = (tool: ToolDef) => {
    if (tool.sub) {
      setOpenSub(openSub === tool.id ? null : tool.id);
      return;
    }
    setOpenSub(null);
    if (tool.id === 'stringing') onOpenAutoString();
    else if (tool.id === 'wire_size') setIsWireSizeModalOpen(true);
    else if (tool.id === 'irradiance_map') {
      store.setShowIrradianceMap(!showIrradianceMap);
      if (!showIrradianceMap) analyseIfNeeded();
    } else if (tool.id === 'solar_access') {
      store.setSolarAccessRun(!solarAccessRun);
      if (!solarAccessRun) analyseIfNeeded();
    } else if (tool.tool) pick(tool.tool);
  };

  const isActive = (tool: ToolDef) => {
    if (tool.id === 'irradiance_map') return showIrradianceMap;
    if (tool.id === 'solar_access') return solarAccessRun;
    return tool.tool === activeTool || !!tool.sub?.some(s => s.tool === activeTool);
  };

  const openTool = TOOLS.find((t): t is ToolDef => t !== 'divider' && t.id === openSub);

  return (
    <div className="studio-left-toolbar" ref={barRef}>
      <div className="tool-list">
        <button className="mobile-drawer-close" onClick={() => store.setMobileDrawer(null)} aria-label="Close tools">
          &times;
        </button>
        {TOOLS.map((tool, idx) => tool === 'divider' ? <div key={`d-${idx}`} className="tool-divider" /> : (
          <button
            key={tool.id}
            data-tool={tool.id}
            className={`tool-btn ${isActive(tool) ? 'active' : ''} ${openSub === tool.id ? 'open' : ''}`}
            onClick={() => handleClick(tool)}
            aria-pressed={isActive(tool)}
            aria-expanded={tool.sub ? openSub === tool.id : undefined}
            title={tool.help}
          >
            {tool.icon}
            <span>{tool.label}</span>
          </button>
        ))}
      </div>

      {openTool?.sub && (
        <div className={`tool-submenu ${openTool.sub.length > 8 ? 'wide' : ''}`} ref={submenuRef} key={openTool.id}>
          <div className="tool-submenu-title">{openTool.help}</div>
          <div className="tool-submenu-items">
            {openTool.sub.map(s => (
              <button
                key={s.label}
                className={`tool-submenu-item ${activeTool === s.tool ? 'active' : ''}`}
                onClick={() => { pick(s.tool); setOpenSub(null); }}
              >
                {s.icon}
                <span style={{ flex: 1 }}>{s.label}</span>
                {s.shortcut && <kbd>{s.shortcut}</kbd>}
              </button>
            ))}
          </div>
        </div>
      )}

      <WireSizeCalculatorModal isOpen={isWireSizeModalOpen} onClose={() => setIsWireSizeModalOpen(false)} />
    </div>
  );
}
