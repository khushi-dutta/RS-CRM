import type { ProfileConfig, StructuralMaterial } from '../store/types';

export const MATERIAL_DENSITIES_KG_M3: Record<StructuralMaterial, number> = {
  steel_galv: 7850,
  aluminum: 2700,
  stainless: 7930,
  concrete: 2400,
};

export const C_CHANNEL_PRESETS: Array<ProfileConfig & { label: string }> = [
  { label: 'Light — 41×41×2.0mm', profile: 'c_channel', dimensionsMm: { width: 41, height: 41 }, thicknessMm: 2.0, material: 'steel_galv', source: 'preset' },
  { label: 'Standard — 41×52×2.5mm', profile: 'c_channel', dimensionsMm: { width: 41, height: 52 }, thicknessMm: 2.5, material: 'steel_galv', source: 'preset' },
  { label: 'Heavy — 80×60×3.0mm', profile: 'c_channel', dimensionsMm: { width: 60, height: 80 }, thicknessMm: 3.0, material: 'steel_galv', source: 'preset' },
  { label: 'Custom', profile: 'c_channel', dimensionsMm: { width: 41, height: 41 }, thicknessMm: 2.0, material: 'steel_galv', source: 'custom' },
];

export const HAT_CHANNEL_PRESETS: Array<ProfileConfig & { label: string }> = [
  { label: 'Light — 40×30×1.5mm', profile: 'hat_channel', dimensionsMm: { topWidth: 40, height: 30, bottomLip: 20 }, thicknessMm: 1.5, material: 'steel_galv', source: 'preset' },
  { label: 'Standard — 50×35×2.0mm', profile: 'hat_channel', dimensionsMm: { topWidth: 50, height: 35, bottomLip: 25 }, thicknessMm: 2.0, material: 'steel_galv', source: 'preset' },
  { label: 'Heavy — 60×40×2.5mm', profile: 'hat_channel', dimensionsMm: { topWidth: 60, height: 40, bottomLip: 30 }, thicknessMm: 2.5, material: 'steel_galv', source: 'preset' },
  { label: 'Rail Aluminum — 40×30×2.0mm', profile: 'hat_channel', dimensionsMm: { topWidth: 40, height: 30, bottomLip: 20 }, thicknessMm: 2.0, material: 'aluminum', source: 'preset' },
  { label: 'Custom', profile: 'hat_channel', dimensionsMm: { topWidth: 40, height: 30, bottomLip: 20 }, thicknessMm: 2.0, material: 'steel_galv', source: 'custom' },
];

export const SHS_PRESETS: Array<ProfileConfig & { label: string }> = [
  { label: 'Light — 100×100×3.0mm', profile: 'shs', dimensionsMm: { width: 100, height: 100 }, thicknessMm: 3.0, material: 'steel_galv', source: 'preset' },
  { label: 'Standard — 140×140×4.0mm', profile: 'shs', dimensionsMm: { width: 140, height: 140 }, thicknessMm: 4.0, material: 'steel_galv', source: 'preset' },
  { label: 'Heavy — 175×175×5.0mm', profile: 'shs', dimensionsMm: { width: 175, height: 175 }, thicknessMm: 5.0, material: 'steel_galv', source: 'preset' },
  { label: 'Custom', profile: 'shs', dimensionsMm: { width: 140, height: 140 }, thicknessMm: 4.0, material: 'steel_galv', source: 'custom' },
];

export const CHS_PRESETS: Array<ProfileConfig & { label: string }> = [
  { label: 'Light — 114mm OD × 3.0mm', profile: 'chs', dimensionsMm: { diameter: 114 }, thicknessMm: 3.0, material: 'steel_galv', source: 'preset' },
  { label: 'Standard — 150mm OD × 4.0mm', profile: 'chs', dimensionsMm: { diameter: 150 }, thicknessMm: 4.0, material: 'steel_galv', source: 'preset' },
  { label: 'Heavy — 219mm OD × 6.0mm', profile: 'chs', dimensionsMm: { diameter: 219 }, thicknessMm: 6.0, material: 'steel_galv', source: 'preset' },
  { label: 'Custom', profile: 'chs', dimensionsMm: { diameter: 150 }, thicknessMm: 4.0, material: 'steel_galv', source: 'custom' },
];

export const L_ANGLE_PRESETS: Array<ProfileConfig & { label: string }> = [
  { label: 'Light — 40×40×3.0mm', profile: 'l_angle', dimensionsMm: { leg1: 40, leg2: 40 }, thicknessMm: 3.0, material: 'steel_galv', source: 'preset' },
  { label: 'Standard — 50×50×4.0mm', profile: 'l_angle', dimensionsMm: { leg1: 50, leg2: 50 }, thicknessMm: 4.0, material: 'steel_galv', source: 'preset' },
  { label: 'Heavy — 65×65×5.0mm', profile: 'l_angle', dimensionsMm: { leg1: 65, leg2: 65 }, thicknessMm: 5.0, material: 'steel_galv', source: 'preset' },
  { label: 'Custom', profile: 'l_angle', dimensionsMm: { leg1: 50, leg2: 50 }, thicknessMm: 4.0, material: 'steel_galv', source: 'custom' },
];

export const DEFAULT_COMPONENT_CONFIG: Record<string, Record<string, ProfileConfig>> = {
  flush_roof: {
    rail: HAT_CHANNEL_PRESETS.find(p => p.label.startsWith('Rail Aluminum'))!,
  },
  elevated_roof: {
    column: C_CHANNEL_PRESETS.find(p => p.label.startsWith('Standard'))!,
    rafter: C_CHANNEL_PRESETS.find(p => p.label.startsWith('Standard'))!,
    rail: HAT_CHANNEL_PRESETS.find(p => p.label.startsWith('Rail Aluminum'))!,
    brace: L_ANGLE_PRESETS.find(p => p.label.startsWith('Standard'))!,
  },
  ballasted_roof: {
    column: C_CHANNEL_PRESETS.find(p => p.label.startsWith('Standard'))!,
    rafter: C_CHANNEL_PRESETS.find(p => p.label.startsWith('Standard'))!,
    rail: HAT_CHANNEL_PRESETS.find(p => p.label.startsWith('Rail Aluminum'))!,
    brace: L_ANGLE_PRESETS.find(p => p.label.startsWith('Standard'))!,
  },
  fixed_tilt_single: {
    column: C_CHANNEL_PRESETS.find(p => p.label.startsWith('Heavy'))!,
    rafter: C_CHANNEL_PRESETS.find(p => p.label.startsWith('Standard'))!,
    purlin: HAT_CHANNEL_PRESETS.find(p => p.label.startsWith('Standard'))!,
    brace: L_ANGLE_PRESETS.find(p => p.label.startsWith('Standard'))!,
  },
  fixed_tilt_double: {
    column: C_CHANNEL_PRESETS.find(p => p.label.startsWith('Heavy'))!,
    rafter: C_CHANNEL_PRESETS.find(p => p.label.startsWith('Standard'))!,
    purlin: HAT_CHANNEL_PRESETS.find(p => p.label.startsWith('Standard'))!,
    brace: L_ANGLE_PRESETS.find(p => p.label.startsWith('Standard'))!,
  },
  east_west: {
    base_rail: C_CHANNEL_PRESETS.find(p => p.label.startsWith('Standard'))!,
    column: C_CHANNEL_PRESETS.find(p => p.label.startsWith('Light'))!,
    rail: HAT_CHANNEL_PRESETS.find(p => p.label.startsWith('Standard'))!,
  },
  sat_single_axis: {
    torque_tube: CHS_PRESETS.find(p => p.label.startsWith('Standard'))!,
    column: SHS_PRESETS.find(p => p.label.startsWith('Standard'))!,
    rail: HAT_CHANNEL_PRESETS.find(p => p.label.startsWith('Rail Aluminum'))!,
  },
};

export function getProfileWidthHeight(p: ProfileConfig): { widthMm: number; heightMm: number } {
  if (p.profile === 'c_channel') return { widthMm: p.dimensionsMm.width, heightMm: p.dimensionsMm.height };
  if (p.profile === 'hat_channel') return { widthMm: p.dimensionsMm.topWidth + (p.dimensionsMm.bottomLip || 0) * 2, heightMm: p.dimensionsMm.height };
  if (p.profile === 'shs') return { widthMm: p.dimensionsMm.width, heightMm: p.dimensionsMm.height };
  if (p.profile === 'chs') return { widthMm: p.dimensionsMm.diameter, heightMm: p.dimensionsMm.diameter };
  if (p.profile === 'l_angle') return { widthMm: p.dimensionsMm.leg1, heightMm: p.dimensionsMm.leg2 };
  return { widthMm: 50, heightMm: 50 };
}
