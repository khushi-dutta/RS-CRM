// =============================================================================
// Solar Design Studio — Zustand Store with Undo/Redo
// =============================================================================

import { api } from '../../../lib/api';
import { errorText } from '../../../lib/documents';
import { useAuthStore } from '../../../store/authStore';
import { create } from 'zustand';
import { message } from 'antd';
import { dcSystemVoltage } from '../../../utils/sld-calculator';
import type {
  ToolType, ViewMode, DesignRoof, DesignObstruction, DesignSubArray,
  DesignInverter, DesignDimension, DesignTextBlock, DesignData,
  DesignModule, DesignString, LayerVisibility, SolarAccessResult, SolarAccessData, SolarAccessError,
  ModuleSpec, InverterSpec, Point2D, ClipboardItem,
  BOMItem, MountingConfig, DesignElevationMarker,
  EarthingConfig, LightningConfig, MvConfig, CivilConfig, DocControl,
} from './types';
import { uid, pointInPolygon, polygonArea } from '../utils/geometry';
import { generateStructure, resolveMountingConfig } from '../engine/MountingStructureEngine';
import { relayoutSubArrayModules } from '../engine/PlacementEngine';
import { calculateProjectYield } from '../engine/ProjectYield';
import { parseTMY, type HourlyWeatherRecord } from '../engine/TMYImport';
import { parseElevationCsv, TerrainSurface } from '../engine/TerrainSurface';

// ─── Module & Inverter Databases ─────────────────────────────────────────────

export let MODULE_DATABASE: ModuleSpec[] = [
  // Residential (1-20 kW)
  { id: 'res400', brand: 'Generic', model: '400W Mono PERC', wattage: 400, lengthMm: 1722, widthMm: 1134, voc: 41.5, isc: 12.5, vmpp: 34.5, impp: 11.6, efficiency: 0.205, tempCoeffVoc: -0.0028, tempCoeffPmax: -0.0036, noct: 45, weightKg: 21.0, category: 'residential' },
  { id: 'res420', brand: 'Generic', model: '420W TOPCon', wattage: 420, lengthMm: 1722, widthMm: 1134, voc: 42.0, isc: 12.8, vmpp: 35.0, impp: 12.0, efficiency: 0.215, tempCoeffVoc: -0.0026, tempCoeffPmax: -0.0030, noct: 45, weightKg: 21.0, category: 'residential' },
  { id: 'res450', brand: 'Generic', model: '450W TOPCon', wattage: 450, lengthMm: 1722, widthMm: 1134, voc: 42.5, isc: 13.5, vmpp: 35.5, impp: 12.7, efficiency: 0.230, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0029, noct: 45, weightKg: 21.5, category: 'residential' },
  { id: 'res500', brand: 'Generic', model: '500W TOPCon', wattage: 500, lengthMm: 1908, widthMm: 1134, voc: 43.5, isc: 14.2, vmpp: 36.5, impp: 13.7, efficiency: 0.231, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0029, noct: 45, weightKg: 24.0, category: 'residential' },

  // Commercial (20kW-5MW)
  { id: 'com540', brand: 'Generic', model: '540W Mono PERC', wattage: 540, lengthMm: 2278, widthMm: 1134, voc: 49.9, isc: 13.7, vmpp: 42.0, impp: 12.9, efficiency: 0.209, tempCoeffVoc: -0.0028, tempCoeffPmax: -0.0036, noct: 45, weightKg: 27.5, category: 'commercial' },
  { id: 'com550', brand: 'Generic', model: '550W Mono PERC', wattage: 550, lengthMm: 2278, widthMm: 1134, voc: 50.1, isc: 13.9, vmpp: 42.2, impp: 13.0, efficiency: 0.213, tempCoeffVoc: -0.0028, tempCoeffPmax: -0.0035, noct: 45, weightKg: 27.5, category: 'commercial' },
  { id: 'com565', brand: 'Generic', model: '565W TOPCon', wattage: 565, lengthMm: 2278, widthMm: 1134, voc: 50.5, isc: 14.1, vmpp: 42.5, impp: 13.3, efficiency: 0.219, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0030, noct: 45, weightKg: 28.0, category: 'commercial' },
  { id: 'com575', brand: 'Generic', model: '575W TOPCon', wattage: 575, lengthMm: 2278, widthMm: 1134, voc: 51.0, isc: 14.3, vmpp: 42.8, impp: 13.4, efficiency: 0.223, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0029, noct: 45, weightKg: 28.0, category: 'commercial' },
  { id: 'com580', brand: 'Generic', model: '580W TOPCon', wattage: 580, lengthMm: 2278, widthMm: 1134, voc: 51.5, isc: 14.5, vmpp: 43.0, impp: 13.5, efficiency: 0.225, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0029, noct: 45, weightKg: 28.0, category: 'commercial' },
  { id: 'com590', brand: 'Generic', model: '590W TOPCon', wattage: 590, lengthMm: 2278, widthMm: 1134, voc: 52.0, isc: 14.7, vmpp: 43.5, impp: 13.6, efficiency: 0.228, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0029, noct: 45, weightKg: 28.0, category: 'commercial' },

  // Utility
  { id: 'uti600', brand: 'Generic', model: '600W TOPCon', wattage: 600, lengthMm: 2384, widthMm: 1134, voc: 52.5, isc: 15.0, vmpp: 44.0, impp: 13.6, efficiency: 0.222, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0030, noct: 45, weightKg: 31.0, category: 'utility' },
  { id: 'uti620', brand: 'Generic', model: '620W TOPCon', wattage: 620, lengthMm: 2384, widthMm: 1134, voc: 53.0, isc: 15.3, vmpp: 44.5, impp: 13.9, efficiency: 0.229, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0029, noct: 45, weightKg: 31.0, category: 'utility' },
  { id: 'uti650', brand: 'Generic', model: '650W Bifacial TOPCon', wattage: 650, lengthMm: 2384, widthMm: 1303, voc: 53.5, isc: 16.0, vmpp: 45.0, impp: 14.4, efficiency: 0.209, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0030, noct: 45, weightKg: 34.0, category: 'utility' },
  { id: 'uti700', brand: 'Generic', model: '700W Bifacial TOPCon', wattage: 700, lengthMm: 2384, widthMm: 1303, voc: 54.5, isc: 16.8, vmpp: 46.0, impp: 15.2, efficiency: 0.225, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0030, noct: 45, weightKg: 34.5, category: 'utility' },

  // ─── Real Manufacturer Modules (datasheet-sourced) ──────────────────────────
  // Most utility-class 530-600W modules in India are also used on commercial and
  // larger residential rooftops, so they are tagged for multiple project types.
  // tempCoeffPmax (γ Pmax) and noct are taken from each manufacturer datasheet.

  // Tata Power Solar — TP540HG10W Series (72 mono half-cut / 144 cells, 1134×2278×35)
  // Datasheet thermal: γ Pmax −0.34%/°C, β Voc −0.27%/°C, NMOT 44 °C.
  { id: 'tata-tp540hg10w-540', brand: 'Tata Power Solar', model: 'TP540HG10W SERIES (540-545)W', wattage: 540, lengthMm: 2278, widthMm: 1134, voc: 49.7, isc: 13.85, vmpp: 41.7, impp: 12.95, efficiency: 0.2091, tempCoeffVoc: -0.0027, tempCoeffPmax: -0.0034, noct: 44, maxSeriesFuse: 25, weightKg: 28.5, categories: ['residential', 'commercial', 'utility'], cellType: 'Mono PERC Half-cut', datasheetUrl: 'https://www.tatapowersolar.com/manufacturing-edge/solar-modules-and-cells/' },
  { id: 'tata-tp540hg10w-525', brand: 'Tata Power Solar', model: 'TP540HG10W SERIES (525-545)W', wattage: 525, lengthMm: 2278, widthMm: 1134, voc: 49.4, isc: 13.70, vmpp: 41.2, impp: 12.75, efficiency: 0.2033, tempCoeffVoc: -0.0027, tempCoeffPmax: -0.0034, noct: 44, maxSeriesFuse: 25, weightKg: 28.5, categories: ['residential', 'commercial', 'utility'], cellType: 'Mono PERC Half-cut', datasheetUrl: 'https://www.tatapowersolar.com/manufacturing-edge/solar-modules-and-cells/' },
  { id: 'tata-tp540hg10w-520', brand: 'Tata Power Solar', model: 'TP540HG10W SERIES (520-545)W', wattage: 520, lengthMm: 2278, widthMm: 1134, voc: 49.3, isc: 13.65, vmpp: 41.0, impp: 12.68, efficiency: 0.2014, tempCoeffVoc: -0.0027, tempCoeffPmax: -0.0034, noct: 44, maxSeriesFuse: 25, weightKg: 28.5, categories: ['residential', 'commercial', 'utility'], cellType: 'Mono PERC Half-cut', datasheetUrl: 'https://www.tatapowersolar.com/manufacturing-edge/solar-modules-and-cells/' },
  { id: 'tata-tc540hg10r-530', brand: 'Tata Power Solar Systems Ltd.', model: 'TC 540 HG10R SERIES (530-540)W', wattage: 530, lengthMm: 2278, widthMm: 1134, voc: 49.5, isc: 13.75, vmpp: 41.4, impp: 12.80, efficiency: 0.2052, tempCoeffVoc: -0.0027, tempCoeffPmax: -0.0034, noct: 44, maxSeriesFuse: 25, weightKg: 28.5, categories: ['residential', 'commercial', 'utility'], cellType: 'Mono PERC Half-cut', datasheetUrl: 'https://www.tatapowersolar.com/manufacturing-edge/solar-modules-and-cells/' },
  // TP600LG10TB — TOPCon bifacial. Datasheet thermal: γ Pmax −0.30%/°C, β Voc −0.25%/°C, NMOT 45 °C.
  { id: 'tata-tp600lg10tb-600', brand: 'Tata Power Solar', model: 'TP600LG10TB (575-600)W', wattage: 600, lengthMm: 2384, widthMm: 1134, voc: 53.6, isc: 14.30, vmpp: 44.6, impp: 13.45, efficiency: 0.2154, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0030, noct: 45, maxSeriesFuse: 25, weightKg: 32.0, categories: ['commercial', 'utility'], cellType: 'TOPCon Bifacial', datasheetUrl: 'https://www.tatapowersolar.com/manufacturing-edge/solar-modules-and-cells/' },

  // Waaree Energies — most-sold Indian brand (mono PERC + bifacial)
  { id: 'waaree-wsmd-540', brand: 'Waaree Energies', model: 'WSMD-540 (540W Bifacial)', wattage: 540, lengthMm: 2279, widthMm: 1134, voc: 49.7, isc: 13.86, vmpp: 41.6, impp: 12.98, efficiency: 0.2090, tempCoeffVoc: -0.0026, tempCoeffPmax: -0.0035, noct: 45, maxSeriesFuse: 25, weightKg: 32.0, categories: ['residential', 'commercial', 'utility'], cellType: 'Mono PERC Bifacial', datasheetUrl: 'https://shop.waaree.com/waaree-540wp-144-cells-24-volts-mono-perc-solar-modules/' },
  { id: 'waaree-wsm-545', brand: 'Waaree Energies', model: 'WSM-545 (545W Mono PERC)', wattage: 545, lengthMm: 2279, widthMm: 1134, voc: 49.9, isc: 13.92, vmpp: 41.8, impp: 13.04, efficiency: 0.2110, tempCoeffVoc: -0.0026, tempCoeffPmax: -0.0035, noct: 45, maxSeriesFuse: 25, weightKg: 28.5, categories: ['residential', 'commercial', 'utility'], cellType: 'Mono PERC Half-cut', datasheetUrl: 'https://shop.waaree.com/waaree-540wp-144-cells-24-volts-mono-perc-solar-modules/' },
  { id: 'waaree-575-topcon', brand: 'Waaree Energies', model: 'WSMTD-575 (575W TOPCon)', wattage: 575, lengthMm: 2278, widthMm: 1134, voc: 51.1, isc: 14.30, vmpp: 42.6, impp: 13.50, efficiency: 0.2226, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0029, noct: 45, maxSeriesFuse: 25, weightKg: 32.0, categories: ['commercial', 'utility'], cellType: 'TOPCon Bifacial', datasheetUrl: 'https://www.waaree.com/' },

  // Vikram Solar — Somera / Paradea series
  { id: 'vikram-somera-545', brand: 'Vikram Solar', model: 'Somera (545W Mono PERC)', wattage: 545, lengthMm: 2277, widthMm: 1133, voc: 49.8, isc: 13.90, vmpp: 41.7, impp: 13.07, efficiency: 0.2113, tempCoeffVoc: -0.0026, tempCoeffPmax: -0.0036, noct: 42, maxSeriesFuse: 25, weightKg: 28.5, categories: ['residential', 'commercial', 'utility'], cellType: 'Mono PERC Half-cut', datasheetUrl: 'https://www.scribd.com/document/800734771/DATA-SHEET-545WP-2277x1133x35mm' },
  { id: 'vikram-paradea-565', brand: 'Vikram Solar', model: 'Paradea (565W TOPCon Bifacial)', wattage: 565, lengthMm: 2278, widthMm: 1134, voc: 50.8, isc: 14.18, vmpp: 42.3, impp: 13.36, efficiency: 0.2187, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0030, noct: 42, maxSeriesFuse: 25, weightKg: 32.0, categories: ['commercial', 'utility'], cellType: 'TOPCon Bifacial', datasheetUrl: 'https://www.vikramsolar.com/products/paradea-525-550w-144-cell/' },

  // Jinko Solar — Tiger Neo N-type 72HL4-BDV (bifacial dual-glass, 2278×1134×30)
  { id: 'jinko-jkm565n-570', brand: 'Jinko Solar', model: 'JKM565N-72HL4-BDV (570-585)W', wattage: 570, lengthMm: 2278, widthMm: 1134, voc: 51.07, isc: 14.25, vmpp: 42.29, impp: 13.48, efficiency: 0.2207, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0029, noct: 45, maxSeriesFuse: 25, weightKg: 32.0, categories: ['commercial', 'utility'], cellType: 'TOPCon N-type Bifacial', datasheetUrl: 'https://www.solartraders.com/en/products/modules/jinko-solar-jkm565n-72hl4-bdv' },

  // Adani Solar — ELAN SHINE TOPCon ASB-M10-144 (bifacial, 2278×1134×30)
  { id: 'adani-asb-m10-144-570', brand: 'Adani Solar', model: 'ELAN SHINE TOPCON ASB-M10-144-550 (570-575)W', wattage: 570, lengthMm: 2278, widthMm: 1134, voc: 50.9, isc: 14.20, vmpp: 42.4, impp: 13.45, efficiency: 0.2208, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0030, noct: 45, maxSeriesFuse: 25, weightKg: 32.0, categories: ['commercial', 'utility'], cellType: 'TOPCon Bifacial', datasheetUrl: 'https://www.adanisolar.com/' },
  { id: 'adani-shine-545-perc', brand: 'Adani Solar', model: 'ETERNAL SHINE ASM-M10-144 (520-545)W', wattage: 545, lengthMm: 2278, widthMm: 1134, voc: 49.8, isc: 13.92, vmpp: 41.8, impp: 13.04, efficiency: 0.2119, tempCoeffVoc: -0.0026, tempCoeffPmax: -0.0035, noct: 43, maxSeriesFuse: 25, weightKg: 28.5, categories: ['residential', 'commercial', 'utility'], cellType: 'Mono PERC Half-cut', datasheetUrl: 'https://www.scribd.com/document/817535506/Datasheet-Adani-Solar-India-520w-530w-535w-540w-545w-Mbb-p-Type-Mono-Perc-Half-Cut-Backsheet-182mm-Eternal-Shine' },

  // RenewSys India — DESERV EXTREME 144X (TOPCon bifacial dual-glass, 2278×1134×30)
  { id: 'renewsys-deserv-extreme-585', brand: 'RenewSys India Pvt. Ltd', model: 'DESERV EXTREME 144X (585-600)W', wattage: 585, lengthMm: 2278, widthMm: 1134, voc: 51.3, isc: 14.40, vmpp: 42.7, impp: 13.70, efficiency: 0.2270, tempCoeffVoc: -0.0025, tempCoeffPmax: -0.0030, noct: 45, maxSeriesFuse: 25, weightKg: 32.5, categories: ['commercial', 'utility'], cellType: 'TOPCon Bifacial', datasheetUrl: 'https://www.renewsysworld.com/deserv-extreme' },

  // Bluesun Solar — BSM550M10-72HBD (bifacial dual-glass mono, 2279×1134×35)
  { id: 'bluesun-bsm550m10-540', brand: 'BLUESUN SOLAR CO.,LTD', model: 'BSM550M10-72HBD (540-550)W', wattage: 540, lengthMm: 2279, widthMm: 1134, voc: 49.6, isc: 13.95, vmpp: 41.7, impp: 12.95, efficiency: 0.2090, tempCoeffVoc: -0.0026, tempCoeffPmax: -0.0035, noct: 45, maxSeriesFuse: 25, weightKg: 32.0, categories: ['residential', 'commercial', 'utility'], cellType: 'Mono PERC Bifacial', datasheetUrl: 'https://ussolarsupplier.com/products/bluesun-solarhome-bsm550m10-72hbd' },

  // Topsun — TS-M425 (mono half-cut, 2094×1038×35) — rooftop residential
  { id: 'topsun-ts-m425-425', brand: 'Topsun Co., Ltd.', model: 'TS-M425', wattage: 425, lengthMm: 2094, widthMm: 1038, voc: 46.5, isc: 11.60, vmpp: 38.8, impp: 10.96, efficiency: 0.1956, tempCoeffVoc: -0.0027, tempCoeffPmax: -0.0037, noct: 45, maxSeriesFuse: 20, weightKg: 24.0, categories: ['residential', 'commercial'], cellType: 'Mono PERC Half-cut' },

  // Ningbo Huashun — SH-250S5 (poly 60-cell, 1640×992×40) — small residential
  { id: 'huashun-sh-250s5-250', brand: 'Ningbo Huashun Solar Energy Technology Co., Ltd.', model: 'SH-250S5', wattage: 250, lengthMm: 1640, widthMm: 992, voc: 37.5, isc: 8.80, vmpp: 30.5, impp: 8.20, efficiency: 0.1537, tempCoeffVoc: -0.0032, tempCoeffPmax: -0.0041, noct: 45, maxSeriesFuse: 15, weightKg: 19.0, categories: ['residential'], cellType: 'Polycrystalline' },

  // Atsun Solar — ATM-20 (small off-grid module, 530×350×25)
  // Efficiency = 18 W ÷ (0.530 × 0.350 m² × 1000 W/m²) = 9.7% (was wrongly 15%).
  { id: 'atsun-atm-20-18', brand: 'Atsun Solar Electric Technology Co., Ltd.', model: 'ATM-20 (18W)', wattage: 18, lengthMm: 530, widthMm: 350, voc: 22.3, isc: 1.05, vmpp: 18.2, impp: 0.99, efficiency: 0.097, tempCoeffVoc: -0.0033, tempCoeffPmax: -0.0043, noct: 45, weightKg: 2.0, categories: ['residential'], cellType: 'Polycrystalline' },
];

export let INVERTER_DATABASE: InverterSpec[] = [
  // Residential — MPPT windows are class-typical values for each voltage class
  // (generic units); real manufacturer entries below carry datasheet values.
  { id: 'resi1', brand: 'Generic', model: '1kW String', capacityKw: 1, maxInputVoltage: 500, minMpptVoltage: 80, maxMpptVoltage: 450, maxCurrentPerMppt: 12.5, mpptCount: 1, minString: 3, maxString: 6, efficiency: 0.97, phase: 'Single', category: 'residential' },
  { id: 'resi2', brand: 'Generic', model: '2kW String', capacityKw: 2, maxInputVoltage: 500, minMpptVoltage: 80, maxMpptVoltage: 450, maxCurrentPerMppt: 12.5, mpptCount: 1, minString: 4, maxString: 8, efficiency: 0.97, phase: 'Single', category: 'residential' },
  { id: 'resi3', brand: 'Generic', model: '3kW String', capacityKw: 3, maxInputVoltage: 600, minMpptVoltage: 90, maxMpptVoltage: 520, maxCurrentPerMppt: 14, mpptCount: 2, minString: 5, maxString: 12, efficiency: 0.975, phase: 'Single', category: 'residential' },
  { id: 'resi5', brand: 'Generic', model: '5kW String', capacityKw: 5, maxInputVoltage: 600, minMpptVoltage: 90, maxMpptVoltage: 520, maxCurrentPerMppt: 14, mpptCount: 2, minString: 6, maxString: 14, efficiency: 0.975, phase: 'Single', category: 'residential' },
  { id: 'resi6', brand: 'Generic', model: '6kW String', capacityKw: 6, maxInputVoltage: 600, minMpptVoltage: 90, maxMpptVoltage: 520, maxCurrentPerMppt: 14, mpptCount: 2, minString: 6, maxString: 16, efficiency: 0.975, phase: 'Single', category: 'residential' },
  { id: 'resi8', brand: 'Generic', model: '8kW String', capacityKw: 8, maxInputVoltage: 1000, minMpptVoltage: 160, maxMpptVoltage: 850, maxCurrentPerMppt: 26, mpptCount: 2, minString: 7, maxString: 20, efficiency: 0.98, phase: 'Three', category: 'residential' },
  { id: 'resi10', brand: 'Generic', model: '10kW String', capacityKw: 10, maxInputVoltage: 1000, minMpptVoltage: 160, maxMpptVoltage: 850, maxCurrentPerMppt: 26, mpptCount: 2, minString: 8, maxString: 22, efficiency: 0.98, phase: 'Three', category: 'residential' },

  // Commercial
  { id: 'com20', brand: 'Generic', model: '20kW String', capacityKw: 20, maxInputVoltage: 1000, minMpptVoltage: 200, maxMpptVoltage: 850, maxCurrentPerMppt: 26, mpptCount: 3, minString: 8, maxString: 22, efficiency: 0.982, phase: 'Three', category: 'commercial' },
  { id: 'com30', brand: 'Generic', model: '30kW String', capacityKw: 30, maxInputVoltage: 1000, minMpptVoltage: 200, maxMpptVoltage: 850, maxCurrentPerMppt: 26, mpptCount: 4, minString: 8, maxString: 22, efficiency: 0.984, phase: 'Three', category: 'commercial' },
  { id: 'com50', brand: 'Generic', model: '50kW String', capacityKw: 50, maxInputVoltage: 1100, minMpptVoltage: 200, maxMpptVoltage: 1000, maxCurrentPerMppt: 26, mpptCount: 5, minString: 10, maxString: 24, efficiency: 0.985, phase: 'Three', category: 'commercial' },
  { id: 'com80', brand: 'Generic', model: '80kW String', capacityKw: 80, maxInputVoltage: 1100, minMpptVoltage: 200, maxMpptVoltage: 1000, maxCurrentPerMppt: 26, mpptCount: 6, minString: 10, maxString: 24, efficiency: 0.985, phase: 'Three', category: 'commercial' },
  { id: 'com100', brand: 'Generic', model: '100kW String', capacityKw: 100, maxInputVoltage: 1100, minMpptVoltage: 200, maxMpptVoltage: 1000, maxCurrentPerMppt: 26, mpptCount: 9, minString: 12, maxString: 24, efficiency: 0.986, phase: 'Three', category: 'commercial' },
  { id: 'com110', brand: 'Generic', model: '110kW String', capacityKw: 110, maxInputVoltage: 1100, minMpptVoltage: 200, maxMpptVoltage: 1000, maxCurrentPerMppt: 26, mpptCount: 9, minString: 12, maxString: 24, efficiency: 0.987, phase: 'Three', category: 'commercial' },
  { id: 'com125', brand: 'Generic', model: '125kW String', capacityKw: 125, maxInputVoltage: 1500, minMpptVoltage: 500, maxMpptVoltage: 1350, maxCurrentPerMppt: 30, mpptCount: 10, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'commercial' },

  // Utility
  { id: 'uti250', brand: 'Generic', model: '250kW Central', capacityKw: 250, maxInputVoltage: 1500, minMpptVoltage: 500, maxMpptVoltage: 1500, maxCurrentPerMppt: 30, mpptCount: 12, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'utility' },
  { id: 'uti500', brand: 'Generic', model: '500kW Central', capacityKw: 500, maxInputVoltage: 1500, minMpptVoltage: 875, maxMpptVoltage: 1300, mpptCount: 1, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'utility' },
  { id: 'uti1000', brand: 'Generic', model: '1MW Central', capacityKw: 1000, maxInputVoltage: 1500, minMpptVoltage: 875, maxMpptVoltage: 1300, mpptCount: 1, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'utility' },
  { id: 'uti2500', brand: 'Generic', model: '2.5MW Central', capacityKw: 2500, maxInputVoltage: 1500, minMpptVoltage: 875, maxMpptVoltage: 1300, mpptCount: 1, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'utility' },
  { id: 'uti3125', brand: 'Generic', model: '3.125MW Central', capacityKw: 3125, maxInputVoltage: 1500, minMpptVoltage: 875, maxMpptVoltage: 1300, mpptCount: 1, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'utility' },

  // ─── Real Manufacturer Inverters (datasheet-sourced) ────────────────────────
  // Residential — single-phase string inverters widely used in Indian rooftop
  // Growatt MIN TL-X datasheet: MIN 3000TL-X max DC 500 V (MPPT 80–500 V);
  // MIN 5000/6000TL-X max DC 550 V (MPPT 80–550 V); 12.5 A per MPPT, 1 string
  // per MPPT. (Was wrongly listed as 1100 V, which let the auto-stringer build
  // ~24-module strings — double the inverter's real voltage limit.)
  { id: 'growatt-min3000tlx', brand: 'Growatt', model: 'MIN 3000TL-X', capacityKw: 3, maxInputVoltage: 500, minMpptVoltage: 80, maxMpptVoltage: 500, maxCurrentPerMppt: 12.5, mpptCount: 2, minString: 5, maxString: 10, efficiency: 0.982, phase: 'Single', categories: ['residential'], datasheetUrl: 'https://growatt.tech/product/growatt-min-5000-tl-x-1-phase-inverter/' },
  { id: 'growatt-min5000tlx', brand: 'Growatt', model: 'MIN 5000TL-X', capacityKw: 5, maxInputVoltage: 550, minMpptVoltage: 80, maxMpptVoltage: 550, maxCurrentPerMppt: 12.5, mpptCount: 2, minString: 6, maxString: 11, efficiency: 0.984, phase: 'Single', categories: ['residential'], datasheetUrl: 'https://growatt.tech/product/growatt-min-5000-tl-x-1-phase-inverter/' },
  { id: 'growatt-min6000tlx', brand: 'Growatt', model: 'MIN 6000TL-X', capacityKw: 6, maxInputVoltage: 550, minMpptVoltage: 80, maxMpptVoltage: 550, maxCurrentPerMppt: 12.5, mpptCount: 2, minString: 6, maxString: 11, efficiency: 0.984, phase: 'Single', categories: ['residential'], datasheetUrl: 'https://growatt.tech/product/growatt-min-5000-tl-x-1-phase-inverter/' },
  // Solis S6 datasheet: MPPT 90–520 V, 14 A per MPPT.
  { id: 'solis-s6-gr1p5k', brand: 'Solis', model: 'S6-GR1P5K', capacityKw: 5, maxInputVoltage: 600, minMpptVoltage: 90, maxMpptVoltage: 520, maxCurrentPerMppt: 14, mpptCount: 2, minString: 6, maxString: 12, efficiency: 0.981, phase: 'Single', categories: ['residential'], datasheetUrl: 'https://www.solisinverters.com/in/solarinverter1/700-3600w_mini_s6_in.html' },
  // GoodWe MS-series datasheet: 3 MPPTs (was wrongly 2), MPPT 80–550 V, 16 A per MPPT.
  { id: 'goodwe-gw5000-ms', brand: 'GoodWe', model: 'GW5000-MS (MS G3)', capacityKw: 5, maxInputVoltage: 600, minMpptVoltage: 80, maxMpptVoltage: 550, maxCurrentPerMppt: 16, mpptCount: 3, minString: 6, maxString: 12, efficiency: 0.978, phase: 'Single', categories: ['residential'], datasheetUrl: 'https://en.goodwe.com/Ftp/EN/Downloads/Datasheet/GW_MS%2016A_Datasheet-EN.pdf' },
  // Sungrow RS datasheet: MPPT 40–560 V, 16 A per MPPT.
  { id: 'sungrow-sg5.0rs', brand: 'Sungrow', model: 'SG5.0RS', capacityKw: 5, maxInputVoltage: 600, minMpptVoltage: 40, maxMpptVoltage: 560, maxCurrentPerMppt: 16, mpptCount: 2, minString: 6, maxString: 12, efficiency: 0.982, phase: 'Single', categories: ['residential'], datasheetUrl: 'https://www.sungrowpower.com/in/en/products/string-inverter' },
  // Sungrow RT datasheet: MPPT 160–1000 V; 25 A on MPPT A (12.5 A on B).
  { id: 'sungrow-sg10rt', brand: 'Sungrow', model: 'SG10RT', capacityKw: 10, maxInputVoltage: 1100, minMpptVoltage: 160, maxMpptVoltage: 1000, maxCurrentPerMppt: 25, mpptCount: 2, minString: 7, maxString: 20, efficiency: 0.984, phase: 'Three', categories: ['residential', 'commercial'], datasheetUrl: 'https://www.sungrowpower.com/in/en/products/string-inverter' },

  // Commercial — three-phase string inverters (1100 VDC, multi-MPPT)
  // Sungrow CX datasheet: MPPT 200–1000 V, 26 A per MPPT.
  { id: 'sungrow-sg33cx', brand: 'Sungrow', model: 'SG33CX', capacityKw: 33, maxInputVoltage: 1100, minMpptVoltage: 200, maxMpptVoltage: 1000, maxCurrentPerMppt: 26, mpptCount: 3, minString: 8, maxString: 22, efficiency: 0.985, phase: 'Three', categories: ['commercial'], datasheetUrl: 'https://www.sungrowpower.com/in/en/products/string-inverter/b-sg110cx' },
  { id: 'sungrow-sg50cx', brand: 'Sungrow', model: 'SG50CX', capacityKw: 50, maxInputVoltage: 1100, minMpptVoltage: 200, maxMpptVoltage: 1000, maxCurrentPerMppt: 26, mpptCount: 5, minString: 10, maxString: 24, efficiency: 0.986, phase: 'Three', categories: ['commercial'], datasheetUrl: 'https://www.sungrowpower.com/in/en/products/string-inverter/b-sg110cx' },
  { id: 'sungrow-sg110cx', brand: 'Sungrow', model: 'SG110CX', capacityKw: 110, maxInputVoltage: 1100, minMpptVoltage: 200, maxMpptVoltage: 1000, maxCurrentPerMppt: 26, mpptCount: 9, minString: 12, maxString: 24, efficiency: 0.987, phase: 'Three', categories: ['commercial', 'utility'], datasheetUrl: 'https://www.sungrowpower.com/in/en/products/string-inverter/b-sg110cx' },
  // Growatt MAX 125KTL3-X LV datasheet: MPPT 180–1000 V, 32 A per MPPT, 10 MPPTs.
  { id: 'growatt-max125ktl3', brand: 'Growatt', model: 'MAX 125KTL3-X LV', capacityKw: 125, maxInputVoltage: 1100, minMpptVoltage: 180, maxMpptVoltage: 1000, maxCurrentPerMppt: 32, mpptCount: 10, minString: 12, maxString: 26, efficiency: 0.988, phase: 'Three', categories: ['commercial', 'utility'], datasheetUrl: 'https://photonik.solar/products/inverters/growatt/' },
  // GoodWe MT datasheet: 4 MPP trackers (was wrongly 8), MPPT 200–1000 V, 44 A per MPPT.
  { id: 'goodwe-gw80k-mt', brand: 'GoodWe', model: 'GW80K-MT', capacityKw: 80, maxInputVoltage: 1100, minMpptVoltage: 200, maxMpptVoltage: 1000, maxCurrentPerMppt: 44, mpptCount: 4, minString: 10, maxString: 24, efficiency: 0.988, phase: 'Three', categories: ['commercial'], datasheetUrl: 'https://en.goodwe.com/Ftp/EN/Downloads/Datasheet/GW_MT_Datasheet-EN.pdf' },

  // Utility — central / modular inverters (1500 VDC)
  // Sungrow SG250HX datasheet: MPPT 500–1500 V, 26 A per MPPT (2×13 A strings).
  { id: 'sungrow-sg250hx', brand: 'Sungrow', model: 'SG250HX', capacityKw: 250, maxInputVoltage: 1500, minMpptVoltage: 500, maxMpptVoltage: 1500, maxCurrentPerMppt: 26, mpptCount: 12, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', categories: ['utility'], datasheetUrl: 'https://www.sungrowpower.com/in/en/products/string-inverter' },
  // Sungrow SG3125HV datasheet: MPP window 875–1300 V (central, single MPPT bus).
  { id: 'sungrow-sg3125hv', brand: 'Sungrow', model: 'SG3125HV-MV', capacityKw: 3125, maxInputVoltage: 1500, minMpptVoltage: 875, maxMpptVoltage: 1300, mpptCount: 1, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', categories: ['utility'], datasheetUrl: 'https://www.sungrowpower.com/in/en/products/modular-inverter/b-sg3125hv-31-32' },
];

// Returns true if an equipment item (module or inverter) is suitable for the
// given project type. Items with `categories` may belong to several segments;
// items with a single `category` are matched against it; items with neither
// (generic) match everything.
export function matchesProjectType(
  item: { category?: string; categories?: string[] },
  projectType?: 'residential' | 'commercial' | 'utility',
): boolean {
  if (!projectType) return true;
  if (item.categories && item.categories.length) return item.categories.includes(projectType);
  if (item.category) return item.category === projectType;
  return true;
}

export function getBestInverterForSystem(systemKw: number, projectType?: string): InverterSpec {
  if (!INVERTER_DATABASE || INVERTER_DATABASE.length === 0) {
    return {
      id: 'default-inv', brand: 'Solar', model: 'Inverter', capacityKw: Math.max(1, Math.round(systemKw)),
      maxInputVoltage: 1000, minMpptVoltage: 150, maxMpptVoltage: 850, mpptCount: 2, minString: 6, maxString: 20,
      efficiency: 0.98, phase: systemKw > 10 ? 'Three' : 'Single', category: 'commercial'
    };
  }
  if (systemKw <= 0) {
    const def = INVERTER_DATABASE.find(i => matchesProjectType(i, projectType as any) && i.brand !== 'Generic') ||
                INVERTER_DATABASE.find(i => matchesProjectType(i, projectType as any));
    return def || INVERTER_DATABASE[0];
  }
  let candidates = INVERTER_DATABASE.filter(i => matchesProjectType(i, projectType as any));
  if (candidates.length === 0) candidates = INVERTER_DATABASE;

  const targetUnitKw = systemKw < 15 ? systemKw : (systemKw < 200 ? Math.min(100, Math.max(20, systemKw / 2)) : Math.min(500, Math.max(100, systemKw / 3)));
  
  const sorted = [...candidates].sort((a, b) => {
    const diffA = Math.abs(a.capacityKw - targetUnitKw);
    const diffB = Math.abs(b.capacityKw - targetUnitKw);
    if (Math.abs(diffA - diffB) < 0.01) {
      if (a.brand === 'Generic' && b.brand !== 'Generic') return 1;
      if (a.brand !== 'Generic' && b.brand === 'Generic') return -1;
    }
    return diffA - diffB;
  });
  return sorted[0] || INVERTER_DATABASE[0];
}

/**
 * The fewest panels a string needs on this inverter: the datasheet's count, or more when
 * the string's voltage on the hottest day (65 °C cells) would fall below what the inverter tracks.
 */
export function shortestString(inverter: InverterSpec, panel: ModuleSpec): number {
  const gamma = panel.tempCoeffPmax ?? panel.tempCoeffVoc * 1.3;
  const hotVmpp = panel.vmpp * (1 + gamma * (65 - 25));
  return inverter.minMpptVoltage && hotVmpp > 0
    ? Math.max(inverter.minString, Math.ceil(inverter.minMpptVoltage / hotVmpp))
    : inverter.minString;
}

/** True when strings of `min` to `max` panels can use up all of `panels` */
const splitsEvenly = (panels: number, min: number, max: number) => Math.ceil(panels / max) * min <= panels;

/** The string length nearest to `wanted` that leaves no panels over, or `wanted` when some always are. */
function stringLengthFor(panels: number, wanted: number, min: number, max: number): number {
  for (let step = 0; step <= max - min; step++) {
    for (const size of [wanted - step, wanted + step]) {
      if (size >= min && size <= Math.min(max, panels) && splitsEvenly(panels - size, min, max)) return size;
    }
  }
  return wanted;
}

/**
 * The drawn inverters and their strings, when they cover every panel or leave out only panels
 * that are too few to make a string. Null when the wiring is missing or only partly done.
 */
function getFinishedWiring(inverters: DesignInverter[], subArrays: DesignSubArray[]): DesignInverter[] | null {
  const wiredInverters = (inverters || []).filter(i => i.strings && i.strings.length > 0);
  if (wiredInverters.length === 0) return null;
  const panelCount = subArrays.reduce((sum, sa) => sum + (sa.modules?.length || 0), 0);
  const wired = wiredInverters.flatMap(inv => inv.strings.flatMap(str => str.moduleIds || []));
  if (wired.length === panelCount) return wiredInverters;

  const wiredIds = new Set(wired);
  const specs = wiredInverters.flatMap(inv => INVERTER_DATABASE.find(s => s.id === inv.inverterSpecId) ?? []);
  const isFinished = subArrays.every(sa => {
    const panel = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
    const left = (sa.modules || []).filter(m => !wiredIds.has(m.id)).length;
    return left === 0 || (!!panel && specs.some(spec => left < shortestString(spec, panel)));
  });
  return isFinished ? wiredInverters : null;
}

/**
 * The sub-arrays with only the panels that give power: once the wiring is finished, panels left
 * out of it give none. Until then every panel counts, as the studio assumes wiring for all of them.
 */
export function getWiredSubArrays(inverters: DesignInverter[], subArrays: DesignSubArray[]): DesignSubArray[] {
  const wiring = getFinishedWiring(inverters, subArrays);
  if (!wiring) return subArrays;
  const wiredIds = new Set(wiring.flatMap(inv => inv.strings.flatMap(str => str.moduleIds || [])));
  return subArrays.map(sa => (sa.modules.every(m => wiredIds.has(m.id)) ? sa : { ...sa, modules: sa.modules.filter(m => wiredIds.has(m.id)) }));
}

export function getEffectiveInverters(inverters: DesignInverter[], subArrays: DesignSubArray[], projectConfig?: any): DesignInverter[] {
  const totalSubArrayModules = (subArrays || []).reduce((s, sa) => s + (sa.modules?.length || 0), 0);
  if (totalSubArrayModules === 0) return inverters || [];

  const wiring = getFinishedWiring(inverters, subArrays);
  if (wiring) return wiring;

  // Otherwise, auto-synthesize an optimal inverter and stringing lineup that matches the actual solar plant
  const allModIds = (subArrays || []).flatMap(sa => (sa.modules || []).map(m => m.id));
  const sysKw = (subArrays || []).reduce((sum, sa) => {
    const sp = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId) || MODULE_DATABASE[0];
    return sum + ((sa.modules?.length || 0) * (sp?.wattage || 400)) / 1000;
  }, 0);

  const bestSpec = getBestInverterForSystem(sysKw, projectConfig?.type);
  const invCapacity = bestSpec?.capacityKw || 10;
  const neededInvCount = Math.max(1, Math.ceil(sysKw / (invCapacity * 1.25)));

  const firstModSpec = MODULE_DATABASE.find(m => m.id === subArrays[0]?.moduleSpecId) || MODULE_DATABASE[0];
  const targetStrLen = Math.min(bestSpec?.maxString || 24, Math.max(bestSpec?.minString || 8, Math.round(750 / (firstModSpec?.voc || 45))));

  const synthInverters: DesignInverter[] = [];
  let modIdx = 0;
  for (let i = 0; i < neededInvCount; i++) {
    const remainingMods = allModIds.length - modIdx;
    const remainingInvs = neededInvCount - i;
    const modsForThisInv = Math.round(remainingMods / remainingInvs);
    const stringsForThisInv = Math.max(1, Math.ceil(modsForThisInv / targetStrLen));

    const invStrings: DesignString[] = [];
    let invModCount = 0;
    for (let s = 0; s < stringsForThisInv; s++) {
      const takeCount = Math.ceil((modsForThisInv - invModCount) / (stringsForThisInv - s));
      const sliceIds = allModIds.slice(modIdx, modIdx + takeCount);
      if (sliceIds.length > 0) {
        invStrings.push({
          id: `synth-str-${i}-${s}`,
          inverterPlacementId: `synth-inv-${i}`,
          mpptIndex: s % (bestSpec?.mpptCount || 2),
          moduleIds: sliceIds,
        });
        modIdx += sliceIds.length;
        invModCount += sliceIds.length;
      }
    }
    if (invStrings.length > 0) {
      synthInverters.push({
        id: `synth-inv-${i}`,
        inverterSpecId: bestSpec?.id || 'resi5',
        x: subArrays[0]?.modules[0]?.x || 0,
        y: (subArrays[0]?.modules[0]?.y || 0) + 40,
        quantity: 1,
        strings: invStrings,
      });
    }
  }
  return synthInverters;
}

export function getInverterUnitCount(inverters: DesignInverter[]): number {
  return (inverters || []).reduce((sum, inv) => sum + Math.max(0, inv.quantity || 1), 0);
}

export function getTotalInverterCapacityKw(inverters: DesignInverter[]): number {
  return (inverters || []).reduce((sum, inv) => {
    const spec = INVERTER_DATABASE.find(s => s.id === inv.inverterSpecId);
    return spec ? sum + spec.capacityKw * Math.max(0, inv.quantity || 1) : sum;
  }, 0);
}

// ─── Store State Interface ───────────────────────────────────────────────────

export interface DesignStoreState {
  projectId: string | null;
  projectName: string;
  projectConfig: { type: 'residential' | 'commercial' | 'utility'; defaultModuleId: string; defaultInverterId: string; } | null;
  /**
   * Site annual electricity consumption (kWh/year), used to compute the energy
   * offset. Null when the user hasn't entered a load/bill yet — in that case the
   * offset is reported as unavailable rather than a hardcoded guess.
   */
  annualConsumptionKwh: number | null;
  financeOptions: {
    tariffPerKwh: number;
    costPerWp: number;
    /** Paid for power sent to the grid. */
    exportPerKwh: number;
    pmSuryaGhar: boolean;
  };
  /** Site terrain slope for ground-mount pile scheduling (0% = flat). */
  siteTerrain: { slopePercent: number; slopeAzimuthDeg: number };
  setSiteTerrain: (t: Partial<{ slopePercent: number; slopeAzimuthDeg: number }>) => void;
  /** Imported DEM/TIN surface (runtime only) + display info. Overrides slope. */
  demSurface: any | null;
  demInfo: { sampleCount: number; reliefM: number; fileName: string } | null;
  importDEM: (fileText: string, fileName: string) => { ok: boolean; message: string };
  clearDEM: () => void;
  /**
   * Advanced energy-model options surfaced as UI toggles. All default to inert so
   * yields are unchanged until the user opts in.
   *   - soilingEnabled: apply the regional (India) monthly soiling profile
   *   - horizonElevationDeg: uniform far-horizon obstruction angle (0 = open sky)
   *   - bifacialEnabled + bifacialityFactor: model rear-side gain for all modules
   */
  energyOptions: {
    soilingEnabled: boolean;
    horizonElevationDeg: number;
    bifacialEnabled: boolean;
    bifacialityFactor: number;
    /** Sky-view factor for diffuse availability in solar access (0–1, 1=open sky). */
    skyViewFactor: number;
    /** Bypass-diode electrical mismatch model for partial shading. */
    electricalMismatchEnabled?: boolean;
    /** Geometric view-factor rear-irradiance model for bifacial gain. */
    viewFactorBifacialEnabled?: boolean;
  };
  /** Battery energy storage sizing (drives BESS BOM items when enabled). */
  bessConfig: {
    enabled: boolean;
    application: 'backup' | 'peak-shaving' | 'tou-arbitrage' | 'solar-self-consumption';
    targetPowerKw: number;
    targetDurationHours: number;
  };
  setBessConfig: (c: Partial<DesignStoreState['bessConfig']>) => void;
  earthingConfig: EarthingConfig;
  lightningConfig: LightningConfig;
  mvConfig: MvConfig;
  civilConfig: CivilConfig;
  docControl: DocControl;

  updateEarthingConfig: (c: Partial<EarthingConfig>) => void;
  updateLightningConfig: (c: Partial<LightningConfig>) => void;
  updateMvConfig: (c: Partial<MvConfig>) => void;
  updateCivilConfig: (c: Partial<CivilConfig>) => void;
  updateDocControl: (c: Partial<DocControl>) => void;

  // Design data
  roofs: DesignRoof[];
  obstructions: DesignObstruction[];
  subArrays: DesignSubArray[];
  inverters: DesignInverter[];
  dimensions: DesignDimension[];
  textBlocks: DesignTextBlock[];
  solarAccess: SolarAccessData;
  solarAccessError: SolarAccessError | null;
  solarAccessStale: boolean;
  elevationMarkers: DesignElevationMarker[];
  bomResults: Record<string, BOMItem[]>;

  // UI state
  activeTool: ToolType;
  viewMode: ViewMode;
  /** Pending DXF drawing to seed the in-app CAD editor with (e.g. a generated
   *  fabrication drawing set). Consumed and cleared by CADEditorView on mount. */
  cadSeedDxf: { text: string; name: string } | null;
  selectedIds: string[];
  selectedType: string | null;
  drawingVertices: Point2D[];
  isDrawing: boolean;
  pxPerMeter: number;
  canvasOffset: Point2D;
  canvasScale: number;
  latitude: number;
  // Mobile UI state — which slide-in drawer (if any) is currently open on small screens
  mobileDrawer: 'tools' | 'properties' | null;

  // Layers
  layers: LayerVisibility;

  // Clipboard
  clipboard: ClipboardItem[];
  lastPasteOffset: Point2D | null;
  pasteMode: 'none' | 'mirror' | 'repeat';

  // Undo/Redo
  history: DesignData[];
  future: DesignData[];

  // Auto-save
  isDirty: boolean;
  lastSaved: string | null;
  saveFailed: boolean;
  /** The lead this design was made for. */
  leadId: string | null;

  // Solar access
  solarAccessRun: boolean;
  showIrradianceMap: boolean;

  // Location data
  locationData: { address: string; lat: number; lng: number; elevation: number; imageUrl: string } | null;
  projectOrigin: { lat: number; lng: number; alt: number } | null;

  // Sun path simulation
  sunSimulation: {
    enabled: boolean;
    day: number;
    month: number;
    hour: number;
    minute: number;
    isPlaying: boolean;
    playMode: 'hour' | 'month';
    sunAzimuth: number;
    sunElevation: number;
    shadowPolygons: any[];
  };

  // Irradiance map
  irradianceMap: {
    enabled: boolean;
    fluxData: Float32Array | null;
    minFlux: number;
    maxFlux: number;
    moduleFluxMap: Map<string, number>;
    legendMin: number;
    legendMax: number;
  };

  // Roof heatmaps (ShadingEngine results)
  roofHeatmaps: Record<string, any>;
  setRoofHeatmaps: (data: Record<string, any>) => void;

  // Site weather / solar resource (NASA POWER / NREL NSRDB)
  weatherData: {
    loading: boolean;
    monthlyClearness: number[] | null;
    monthlyGhi: number[] | null;
    monthlyTempC: number[] | null;
    annualGhi: number | null;
    /** Annual-average ground surface albedo (0–1) from the resource dataset. */
    albedo: number | null;
    /** Annual-average wind speed at 50 m (m/s) from the resource dataset. */
    windSpeed50mMs: number | null;
    /** IS 875 basic wind speed (m/s) for the site. */
    basicWindSpeedMs: number | null;
    /** IS 875 wind zone label (I–VI) for the site. */
    windZone: string | null;
    /** Reference city/region the wind zone was resolved from. */
    windZoneReference: string | null;
    source: string | null;
    fetchedAt: string | null;
    /** True when the current resource profile came from an imported TMY /
     *  measured hourly file rather than satellite climatology. Tightens the
     *  P50/P90 uncertainty band. */
    measuredResource?: boolean;
    /** Name of the imported TMY file (for display), when applicable. */
    importedFileName?: string | null;
    /** Retained imported rows for the full hourly yield simulation. */
    hourly?: HourlyWeatherRecord[] | null;
  };
  setWeatherData: (updates: Partial<DesignStoreState['weatherData']>) => void;
  fetchSiteWeather: (opts?: { nrelApiKey?: string; forceRefresh?: boolean }) => Promise<void>;
  importTMYWeather: (fileText: string, fileName: string) => { ok: boolean; message: string; warnings: string[] };
  
  // Diagnostic Mode
  diagnosticPoint: { x: number; y: number; z: number; roofId: string } | null;
  setDiagnosticPoint: (pt: { x: number; y: number; z: number; roofId: string } | null) => void;

  // Thunderstorm & Aerodynamic Uplift Simulation
  thunderstormSim: {
    enabled: boolean;
    windSpeedMs: number;
    rainfallRateMmHr: number;
    autoSurge: boolean;
    detachmentTriggered: boolean;
    /** Worked out by the storm panel, so that the 3D scene breaks at the speed the panel shows. */
    criticalWindSpeedMs: number | null;
  };
  setThunderstormSim: (updates: Partial<DesignStoreState['thunderstormSim']>) => void;

  // Energy results
  energyResults: {
    calculated: boolean;
    lastCalculatedAt: Date | null;
    annualGenerationMWh: number;
    /** Over 25 years. */
    lifetimeGenerationMWh: number;
    specGenKwhPerKwp: number;
    performanceRatio: number;
    energyOffsetPct: number;
    systemKWp: number;
    monthlyBreakdown: number[];
    model: 'hourly-8760' | 'monthly-representative';
    simulatedHours: number;
    clippingLossPct: number;
    inverterLossPct: number;
    temperatureLossPct: number;
  };

  // Canvas UI
  canvasUI: {
    mapSource: 'satellite' | 'hybrid' | 'roadmap' | 'osm';
    threeDSource: 'google-solar-3d' | 'flat-2d';
    dualMapEnabled: boolean;
    compassBearing: number;
  };
  /** Where the mouse is, in metres. On its own, as it changes with every mouse move. */
  cursor: Point2D;

  // Actions
  setActiveTool: (tool: ToolType) => void;
  setViewMode: (mode: ViewMode) => void;
  /** Load a DXF drawing into the CAD editor and switch to the CAD view. */
  openInCadEditor: (text: string, name: string) => void;
  /** Clear the pending CAD seed once the editor has consumed it. */
  consumeCadSeed: () => void;
  selectObjects: (ids: string[], type: string | null) => void;
  clearSelection: () => void;
  setMobileDrawer: (drawer: 'tools' | 'properties' | null) => void;

  // Drawing
  addDrawingVertex: (point: Point2D) => void;
  clearDrawing: () => void;
  setIsDrawing: (v: boolean) => void;

  // Canvas
  setCanvasScale: (s: number) => void;
  setCanvasOffset: (o: Point2D) => void;
  setPxPerMeter: (v: number) => void;
  setLatitude: (lat: number) => void;

  // Roofs
  addRoof: (roof: DesignRoof) => void;
  updateRoof: (id: string, updates: Partial<DesignRoof>) => void;
  deleteRoof: (id: string) => void;

  // Obstructions
  addObstruction: (obs: DesignObstruction) => void;
  updateObstruction: (id: string, updates: Partial<DesignObstruction>) => void;
  deleteObstruction: (id: string) => void;

  // Sub-arrays
  addSubArray: (sa: DesignSubArray) => void;
  updateSubArray: (id: string, updates: Partial<DesignSubArray>) => void;
  deleteSubArray: (id: string) => void;
  setSubArrayMounting: (id: string, config: Partial<MountingConfig>) => void;
  updateBOM: (subArrayId: string) => void;
  relayoutSubArray: (id: string) => void;

  // Modules
  addModuleToSubArray: (subArrayId: string, mod: DesignModule) => void;
  deleteModule: (subArrayId: string, moduleId: string) => void;
  deleteModules: (moduleIds: string[]) => void;

  // Inverters
  addInverter: (inv: DesignInverter) => void;
  updateInverter: (id: string, updates: Partial<DesignInverter>) => void;
  deleteInverter: (id: string) => void;
  addStringToInverter: (inverterId: string, str: DesignString) => void;
  autoStringModules: (options: { method: 'overload' | 'equal'; orientation: 'single' | 'mixed'; inverterId: string }) => void;

  // Dimensions
  addDimension: (dim: DesignDimension) => void;
  deleteDimension: (id: string) => void;

  // Text blocks
  addTextBlock: (tb: DesignTextBlock) => void;
  updateTextBlock: (id: string, updates: Partial<DesignTextBlock>) => void;
  deleteTextBlock: (id: string) => void;

  // Layers
  setLayerVisibility: (layer: keyof LayerVisibility, visible: boolean) => void;

  // Solar access
  setSolarAccess: (result: SolarAccessResult) => void;
  clearSolarAccessError: () => void;
  setSolarAccessRun: (v: boolean) => void;
  setShowIrradianceMap: (v: boolean) => void;
  /** Compute per-module solar access + per-roof shading heatmaps (client-side). */
  runSolarAnalysis: () => Promise<void>;
  /**
   * Mark existing solar-access results stale and schedule a debounced re-run.
   * Call after any edit that changes shading geometry (roofs, obstructions,
   * modules, inverters). No-op until an analysis has been run at least once.
   */
  invalidateSolarAnalysis: () => void;
  /** True while runSolarAnalysis is computing. */
  solarAnalysisComputing: boolean;

  // Location
  setLocationData: (data: { address: string; lat: number; lng: number; elevation: number; imageUrl: string } | null) => void;
  setProjectOrigin: (origin: { lat: number; lng: number; alt: number } | null) => void;
  setProjectConfig: (config: DesignStoreState['projectConfig']) => void;
  setAnnualConsumptionKwh: (kwh: number | null) => void;
  setFinanceOptions: (updates: Partial<DesignStoreState['financeOptions']>) => void;
  setEnergyOptions: (opts: Partial<DesignStoreState['energyOptions']>) => void;

  // Sun simulation
  setSunSimulation: (updates: Partial<DesignStoreState['sunSimulation']>) => void;
  toggleSunSimulation: () => void;
  updateSunPosition: () => void;

  // Irradiance map
  setIrradianceMap: (updates: Partial<DesignStoreState['irradianceMap']>) => void;
  toggleIrradianceMap: () => void;

  // Energy results
  setEnergyResults: (results: Partial<DesignStoreState['energyResults']>) => void;

  // Canvas UI
  setCanvasUI: (updates: Partial<DesignStoreState['canvasUI']>) => void;
  updateCursorPosition: (x: number, y: number) => void;

  // Selection & delete
  deleteSelected: () => void;

  // Clipboard
  copySelected: () => void;
  paste: () => void;
  setPasteMode: (mode: 'none' | 'mirror' | 'repeat') => void;

  // Undo/Redo
  undo: () => void;
  redo: () => void;
  pushHistory: () => void;

  // Save/Load
  /** Saves to the CRM. Gives the design's id, or null when it was not saved. Autosave passes quiet. */
  saveDesign: (options?: { quiet?: boolean }) => Promise<string | null>;
  /** False when the design could not be opened. */
  loadDesign: (designId: string) => Promise<boolean>;
  /** Empties the studio, so one customer's design never carries over into another's. */
  startDesign: (lead?: { id: string; name: string } | null) => void;
  duplicateElement: () => void;
  exportJSON: () => string;
  exportPVsystLayout: () => string;
  /** False when the text is not a design. */
  importJSON: (json: string) => boolean;
}

// ─── Helper to snapshot design data ──────────────────────────────────────────

function getDesignData(state: DesignStoreState): DesignData {
  return {
    roofs: state.roofs,
    obstructions: state.obstructions,
    subArrays: state.subArrays,
    inverters: state.inverters,
    dimensions: state.dimensions,
    textBlocks: state.textBlocks,
    solarAccess: state.solarAccess,
    elevationMarkers: state.elevationMarkers,
  };
}

const snapshotDesign = (state: DesignStoreState): DesignData => JSON.parse(JSON.stringify(getDesignData(state)));

// ─── Saving ──────────────────────────────────────────────────────────────────

/** Everything that has to come back when a design is opened again. */
const SAVED_FIELDS = [
  'roofs', 'obstructions', 'subArrays', 'inverters', 'dimensions', 'textBlocks', 'solarAccess', 'solarAccessRun',
  'elevationMarkers', 'earthingConfig', 'lightningConfig', 'mvConfig', 'civilConfig', 'docControl',
  'projectConfig', 'locationData', 'annualConsumptionKwh', 'financeOptions', 'siteTerrain', 'energyOptions', 'bessConfig', 'pxPerMeter',
] as const;

/** What the proposal needs to know about a design, without opening the studio. */
export interface DesignSummary {
  panelCount: number;
  systemKw: number;
  /** The panel used most. */
  panel: { brand: string; model: string; wattage: number } | null;
  /** Yearly energy as the studio works it out. Missing in designs saved before it was kept. */
  annualKwh?: number | null;
}

export function summarizeDesign(subArrays: DesignSubArray[]): DesignSummary {
  const counts = new Map<ModuleSpec, number>();
  for (const sa of subArrays) {
    const spec = MODULE_DATABASE.find((m) => m.id === sa.moduleSpecId);
    if (spec) counts.set(spec, (counts.get(spec) ?? 0) + sa.modules.length);
  }
  const used = [...counts].filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]);
  const top = used[0]?.[0];
  return {
    panelCount: used.reduce((sum, [, count]) => sum + count, 0),
    systemKw: used.reduce((sum, [spec, count]) => sum + count * spec.wattage, 0) / 1000,
    panel: top ? { brand: top.brand, model: top.model, wattage: top.wattage } : null,
  };
}

function getSavedDesign(s: DesignStoreState) {
  return {
    ...Object.fromEntries(SAVED_FIELDS.map((key) => [key, s[key]])),
    summary: {
      ...summarizeDesign(getWiredSubArrays(s.inverters, s.subArrays)),
      annualKwh: calculateProjectYield(s)?.annualKwh ?? null,
    },
  };
}

/** Changes whenever another design is opened, so a late answer cannot land in the wrong one. */
let designSession = 0;
let saving: Promise<string | null> | null = null;

/** Waits for a save that is still on its way, e.g. from a studio that was just left. */
export async function pendingSave() {
  while (saving) await saving;
}

// ─── Solar-analysis invalidation helpers ─────────────────────────────────────

// Debounce timer for auto re-running the solar analysis after scene edits.
let solarRecomputeTimer: ReturnType<typeof setTimeout> | null = null;

// Physical inverter body (m) — matches the wall-snap/3D dimensions in the canvas.
const INVERTER_BODY = { widthM: 0.6, depthM: 0.25, heightM: 0.8 };

/**
 * Inverters as small prism obstructions so they cast shadows like any other
 * roof equipment. Wall-mounted units sit at their stored elevation; surface
 * units sit on whichever roof contains their footprint (else the ground).
 */
function inverterOccluderObstructions(s: DesignStoreState): DesignObstruction[] {
  return s.inverters.map(inv => {
    const halfW = (INVERTER_BODY.widthM / 2) * s.pxPerMeter;
    const halfD = (INVERTER_BODY.depthM / 2) * s.pxPerMeter;
    const rad = ((inv.rotation || 0) * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const corner = (dx: number, dy: number): Point2D => ({
      x: inv.x + dx * cos - dy * sin,
      y: inv.y + dx * sin + dy * cos,
    });
    let baseHeight: number;
    if (inv.mountType === 'wall' && inv.elevation !== undefined) {
      baseHeight = Math.max(0, inv.elevation - INVERTER_BODY.heightM / 2);
    } else {
      const roof = s.roofs.find(r =>
        r.vertices.length >= 3 && pointInPolygon({ x: inv.x, y: inv.y }, r.vertices));
      baseHeight = roof ? (roof.baseHeight || 0) + (roof.height ?? 3) + 0.2 : 0;
    }
    return {
      id: `inv-occluder-${inv.id}`,
      type: 'other',
      roofId: inv.roofId || '',
      vertices: [corner(-halfW, -halfD), corner(halfW, -halfD), corner(halfW, halfD), corner(-halfW, halfD)],
      height: INVERTER_BODY.heightM,
      baseHeight,
    } as DesignObstruction;
  });
}

// ─── Create Store ────────────────────────────────────────────────────────────

export const useDesignStore = create<DesignStoreState>()((set, get) => ({
  projectId: null,
  projectName: '',
  projectConfig: null,
  annualConsumptionKwh: null,
  financeOptions: { tariffPerKwh: 8, costPerWp: 52, exportPerKwh: 2, pmSuryaGhar: true },
  siteTerrain: { slopePercent: 0, slopeAzimuthDeg: 180 },
  demSurface: null,
  demInfo: null,
  energyOptions: {
    soilingEnabled: false,
    horizonElevationDeg: 0,
    bifacialEnabled: false,
    bifacialityFactor: 0.7,
    skyViewFactor: 1,
    electricalMismatchEnabled: false,
    viewFactorBifacialEnabled: false,
  },
  bessConfig: {
    enabled: false,
    application: 'solar-self-consumption',
    targetPowerKw: 10,
    targetDurationHours: 2,
  },
  earthingConfig: {
    soilResistivityOm: 100,
    faultCurrentKa: 10,
    faultDurationS: 1.0,
    electrodeType: 'gi',
    electrodeLengthM: 3.0,
    electrodeDiameterMm: 17.2,
    surfaceLayerType: 'gravel',
    surfaceLayerResistivityOm: 2500,
    surfaceLayerThicknessM: 0.1,
  },
  lightningConfig: {
    thunderstormDaysPerYear: 40,
    lpsClass: 'III',
    mastHeightM: 5.0,
    protectionAngleMode: false,
  },
  mvConfig: {
    voltageGradeKv: 11,
    gridFaultLevelMva: 500,
    transformerOverloadMarginPct: 10,
    transformerZPct: 5.0,
    relayTmsOc: 0.1,
    relayTmsEf: 0.1,
    relayPlugSettingOcPct: 100,
    relayPlugSettingEfPct: 20,
  },
  civilConfig: {
    rainfallIntensityMmHr: 50,
    roadWidthM: 4.0,
    fenceHeightM: 2.0,
    controlRoomX: 0,
    controlRoomY: 0,
    controlRoomWidth: 6,
    controlRoomLength: 8,
    upsAutonomyHours: 4.0,
    upsBatteryVoltage: 48,
    waterLitersPerModule: 4.0,
    cleaningCyclesPerYear: 24,
  },
  docControl: {
    designedBy: 'Engineer',
    checkedBy: 'Senior Engineer',
    approvedBy: 'Engineering Head',
    projectNumber: 'PRJ-001',
    drawingPrefix: 'SLD-GA',
    startDrawingNo: 1,
  },

  // Initial Data
  roofs: [],
  obstructions: [],
  subArrays: [],
  inverters: [],
  dimensions: [],
  textBlocks: [],
  solarAccess: {},
  solarAccessError: null,
  solarAccessStale: false,
  elevationMarkers: [],
  bomResults: {},

  // UI state
  activeTool: 'select',
  viewMode: '2d',
  cadSeedDxf: null,
  selectedIds: [],
  selectedType: null,
  drawingVertices: [],
  isDrawing: false,
  pxPerMeter: 20, // default: 20px = 1m
  canvasOffset: { x: 0, y: 0 },
  canvasScale: 1,
  latitude: 28.6, // Delhi default
  mobileDrawer: null,

  // Layers
  layers: {
    arc: true,
    stringing: true,
    hCenter: false,
    setbackLines: true,
    obstructionLabels: true,
  },

  // Clipboard
  clipboard: [],
  lastPasteOffset: null,
  pasteMode: 'none',

  // Undo/Redo
  history: [],
  future: [],

  // Auto-save
  isDirty: false,
  lastSaved: null,
  saveFailed: false,
  leadId: null,

  // Solar access
  solarAccessRun: false,
  showIrradianceMap: false,
  solarAnalysisComputing: false,

  // Location data
  locationData: null,
  projectOrigin: null,

  // Sun path simulation
  sunSimulation: {
    enabled: false,
    day: new Date().getDate(),
    month: new Date().getMonth() + 1,
    hour: 12,
    minute: 0,
    isPlaying: false,
    playMode: 'hour',
    sunAzimuth: 180,
    sunElevation: 45,
    shadowPolygons: [],
  },

  // Irradiance map
  irradianceMap: {
    enabled: false,
    fluxData: null,
    minFlux: 0,
    maxFlux: 0,
    moduleFluxMap: new Map(),
    legendMin: 0.7,
    legendMax: 1.0,
  },

  // Roof heatmaps
  roofHeatmaps: {},
  setRoofHeatmaps: (data) => set({ roofHeatmaps: data }),

  // Site weather / solar resource
  weatherData: {
    loading: false,
    monthlyClearness: null,
    monthlyGhi: null,
    monthlyTempC: null,
    annualGhi: null,
    albedo: null,
    windSpeed50mMs: null,
    basicWindSpeedMs: null,
    windZone: null,
    windZoneReference: null,
    source: null,
    fetchedAt: null,
    hourly: null,
  },
  setWeatherData: (updates) => set(s => ({
    weatherData: { ...s.weatherData, ...updates },
  })),
  fetchSiteWeather: async (opts = {}) => {
    const s = get();
    const lat = s.locationData?.lat ?? s.projectOrigin?.lat ?? s.latitude;
    const lng = s.locationData?.lng ?? s.projectOrigin?.lng;
    if (lat === undefined || lng === undefined) {
      console.warn('fetchSiteWeather: no location set');
      return;
    }
    // Use an NREL key from the environment if the caller didn't pass one.
    const envKey = (import.meta as any).env?.VITE_NREL_API_KEY || undefined;
    const fetchOpts = { nrelApiKey: opts.nrelApiKey || envKey, forceRefresh: opts.forceRefresh };
    set(st => ({ weatherData: { ...st.weatherData, loading: true } }));
    try {
      const { fetchWeatherData } = await import('../engine/WeatherData');
      const { resolveWindZone } = await import('../engine/IndiaWindZones');
      const result = await fetchWeatherData(lat, lng, fetchOpts);

      // IS 875 wind zone is geography-fixed and resolved from coordinates
      // regardless of whether the resource fetch succeeds.
      const wz = resolveWindZone(lat, lng);

      if (result) {
        set({
          weatherData: {
            loading: false,
            monthlyClearness: result.monthlyClearness,
            monthlyGhi: result.monthlyGhi,
            monthlyTempC: result.monthlyTempC ?? null,
            annualGhi: result.annualGhi,
            albedo: result.annualAlbedo ?? null,
            windSpeed50mMs: result.windSpeed50mMs ?? null,
            basicWindSpeedMs: wz.basicWindSpeedMs,
            windZone: wz.windZone,
            windZoneReference: wz.reference,
            source: result.source,
            fetchedAt: result.fetchedAt,
            measuredResource: false,
            importedFileName: null,
            hourly: null,
          },
        });
      } else {
        // Resource fetch failed, but the wind zone is still resolvable from
        // coordinates, so persist that for accurate structural design.
        set(st => ({
          weatherData: {
            ...st.weatherData,
            loading: false,
            basicWindSpeedMs: wz.basicWindSpeedMs,
            windZone: wz.windZone,
            windZoneReference: wz.reference,
          },
        }));
      }
    } catch (e) {
      console.error('fetchSiteWeather failed', e);
      set(st => ({ weatherData: { ...st.weatherData, loading: false } }));
    }
  },
  importTMYWeather: (fileText, fileName) => {
    const s = get();
    const lat = s.locationData?.lat ?? s.projectOrigin?.lat ?? s.latitude ?? 28.6;
    const lng = s.locationData?.lng ?? s.projectOrigin?.lng ?? 77.2;
    try {
      const r = parseTMY(fileText, lat, lng);
      set(st => ({
        weatherData: {
          ...st.weatherData,
          loading: false,
          monthlyClearness: r.monthlyClearness,
          monthlyGhi: r.monthlyGhi,
          monthlyTempC: r.monthlyTempC ?? st.weatherData.monthlyTempC,
          annualGhi: r.annualGhi,
          source: `TMY: ${r.formatDetected}`,
          fetchedAt: r.fetchedAt,
          measuredResource: true,
          importedFileName: fileName,
          hourly: r.hourly,
        },
      }));
      return {
        ok: true,
        message: `Imported ${r.rowsParsed} hourly rows (${r.formatDetected}). Annual GHI ${r.annualGhi} kWh/m²/day.`,
        warnings: r.warnings,
      };
    } catch (e: any) {
      return { ok: false, message: e?.message || 'Failed to parse weather file.', warnings: [] };
    }
  },

  // Diagnostic mode
  diagnosticPoint: null,
  setDiagnosticPoint: (pt) => set({ diagnosticPoint: pt }),

  // Thunderstorm & Aerodynamic Uplift Simulation
  thunderstormSim: {
    enabled: false,
    windSpeedMs: 32,
    rainfallRateMmHr: 45,
    autoSurge: false,
    detachmentTriggered: false,
    criticalWindSpeedMs: null,
  },
  setThunderstormSim: (updates) => set((s) => ({
    thunderstormSim: { ...s.thunderstormSim, ...updates },
  })),

  // Energy results
  energyResults: {
    calculated: false,
    lastCalculatedAt: null,
    annualGenerationMWh: 0,
    lifetimeGenerationMWh: 0,
    specGenKwhPerKwp: 0,
    performanceRatio: 0,
    energyOffsetPct: 0,
    systemKWp: 0,
    monthlyBreakdown: Array(12).fill(0),
    model: 'monthly-representative',
    simulatedHours: 12,
    clippingLossPct: 0,
    inverterLossPct: 0,
    temperatureLossPct: 0,
  },

  // Canvas UI
  canvasUI: {
    mapSource: 'satellite',
    threeDSource: 'flat-2d',
    dualMapEnabled: false,
    compassBearing: 0,
  },
  cursor: { x: 0, y: 0 },

  // ─── Tool & View ─────────────────────────────────────────────────────────

  setActiveTool: (tool) => set({ activeTool: tool, drawingVertices: [], isDrawing: false }),
  setViewMode: (mode) => set({ viewMode: mode }),
  openInCadEditor: (text, name) => set({ cadSeedDxf: { text, name }, viewMode: 'cad' }),
  consumeCadSeed: () => set({ cadSeedDxf: null }),

  selectObjects: (ids, type) => set({ selectedIds: ids, selectedType: type }),
  clearSelection: () => set({ selectedIds: [], selectedType: null }),
  setMobileDrawer: (drawer) => set({ mobileDrawer: drawer }),

  // ─── Drawing ─────────────────────────────────────────────────────────────

  addDrawingVertex: (point) => set(s => ({ drawingVertices: [...s.drawingVertices, point] })),
  clearDrawing: () => set({ drawingVertices: [], isDrawing: false }),
  setIsDrawing: (v) => set({ isDrawing: v }),

  // ─── Canvas ──────────────────────────────────────────────────────────────

  setCanvasScale: (s) => set({ canvasScale: s }),
  setCanvasOffset: (o) => set({ canvasOffset: o }),
  setPxPerMeter: (v) => set({ pxPerMeter: v }),
  setLatitude: (lat) => set({ latitude: lat }),

  // ─── Roofs ───────────────────────────────────────────────────────────────

  addRoof: (roof) => {
    get().pushHistory();
    set(s => ({ roofs: [...s.roofs, roof], isDirty: true }));
    get().invalidateSolarAnalysis();
  },
  updateRoof: (id, updates) => {
    get().pushHistory();
    set(s => {
      let newSubArrays = s.subArrays;
      if (updates.tilt !== undefined || updates.azimuth !== undefined) {
        newSubArrays = s.subArrays.map(sa => {
          if (sa.roofId === id) {
            return {
              ...sa,
              tilt: updates.tilt !== undefined ? updates.tilt : sa.tilt,
              azimuth: updates.azimuth !== undefined ? updates.azimuth : sa.azimuth,
            };
          }
          return sa;
        });
      }

      return {
        roofs: s.roofs.map(r => r.id === id ? { ...r, ...updates } : r),
        subArrays: newSubArrays,
        isDirty: true,
      };
    });
    get().invalidateSolarAnalysis();
  },
  deleteRoof: (id) => {
    get().pushHistory();
    set(s => {
      const roofToDelete = s.roofs.find(r => r.id === id);
      if (!roofToDelete) return s;

      const textBlocksToKeep = s.textBlocks.filter(tb => {
        const center = { x: tb.x + (tb.width || 100) / 2, y: tb.y + (tb.height || 50) / 2 };
        return !pointInPolygon(center, roofToDelete.vertices);
      });

      const dimensionsToKeep = s.dimensions.filter(dim => {
        const mid = { x: (dim.p1.x + dim.p2.x) / 2, y: (dim.p1.y + dim.p2.y) / 2 };
        return !pointInPolygon(mid, roofToDelete.vertices);
      });

      const obstructionsToKeep = s.obstructions.filter(obs => {
        if (obs.roofId === id) return false;
        let pt = obs.center;
        if (!pt && obs.vertices && obs.vertices.length > 0) pt = obs.vertices[0];
        if (pt && pointInPolygon(pt, roofToDelete.vertices)) return false;
        return true;
      });

      const subArraysToKeep = s.subArrays.filter(sa => {
        if (sa.roofId === id) return false;
        if (sa.modules.length > 0) {
          const pt = { x: sa.modules[0].x, y: sa.modules[0].y };
          if (pointInPolygon(pt, roofToDelete.vertices)) return false;
        }
        return true;
      });

      return {
        roofs: s.roofs.filter(r => r.id !== id),
        obstructions: obstructionsToKeep,
        subArrays: subArraysToKeep,
        textBlocks: textBlocksToKeep,
        dimensions: dimensionsToKeep,
        selectedIds: s.selectedIds.filter(selectedId => selectedId !== id),
        isDirty: true,
      };
    });
    get().invalidateSolarAnalysis();
  },

  // ─── Obstructions ────────────────────────────────────────────────────────

  addObstruction: (obs) => {
    get().pushHistory();
    set(s => ({ obstructions: [...s.obstructions, obs], isDirty: true }));
    get().invalidateSolarAnalysis();
  },
  updateObstruction: (id, updates) => {
    get().pushHistory();
    set(s => ({
      obstructions: s.obstructions.map(o => o.id === id ? { ...o, ...updates } : o),
      isDirty: true,
    }));
    get().invalidateSolarAnalysis();
  },
  deleteObstruction: (id) => {
    get().pushHistory();
    set(s => ({
      obstructions: s.obstructions.filter(o => o.id !== id),
      isDirty: true,
    }));
    get().invalidateSolarAnalysis();
  },

  // ─── Sub-arrays ──────────────────────────────────────────────────────────

  addSubArray: (sa) => {
    get().pushHistory();
    set(s => ({ subArrays: [...s.subArrays, sa], isDirty: true }));
    get().updateBOM(sa.id);
    get().invalidateSolarAnalysis();
  },
  updateSubArray: (id, updates) => {
    get().pushHistory();
    set(s => ({
      subArrays: s.subArrays.map(sa => sa.id === id ? { ...sa, ...updates } : sa),
      isDirty: true,
    }));
    // Settings that change the physical panel grid re-pack auto-filled
    // layouts so the drawn panels always match the new configuration.
    const layoutFields: (keyof DesignSubArray)[] = [
      'orientation', 'moduleSpecId', 'vSpacing', 'hSpacing',
      'tableRows', 'tableCols', 'tableSpacing', 'rowSpacing', 'rowSpacingMode',
      'tilt', 'azimuth',
    ];
    if (layoutFields.some(f => f in updates)) {
      get().relayoutSubArray(id);
    }
    get().updateBOM(id);
    get().invalidateSolarAnalysis();
  },
  relayoutSubArray: (id) => {
    const s = get();
    const sa = s.subArrays.find(x => x.id === id);
    // Only auto-filled layouts are re-packed — hand-placed panels keep
    // their positions (the BOM still recomputes from those positions).
    if (!sa || !sa.autoFilled) return;
    const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
    if (!spec) return;
    const roof = s.roofs.find(r => r.id === sa.roofId);
    const modules = relayoutSubArrayModules(sa, roof, s.obstructions, spec, s.pxPerMeter, s.latitude);
    if (!modules) return;
    set(prev => ({
      subArrays: prev.subArrays.map(x => x.id === id ? { ...x, modules } : x),
      isDirty: true,
    }));
  },
  deleteSubArray: (id) => {
    get().pushHistory();
    set(s => ({
      subArrays: s.subArrays.filter(sa => sa.id !== id),
      bomResults: Object.fromEntries(Object.entries(s.bomResults).filter(([subArrayId]) => subArrayId !== id)),
      isDirty: true,
    }));
    get().invalidateSolarAnalysis();
  },
  setSubArrayMounting: (id, config) => {
    get().pushHistory();
    set(s => ({
      subArrays: s.subArrays.map(sa => sa.id === id
        ? { ...sa, mountingConfig: { ...resolveMountingConfig(sa), ...config } }
        : sa),
      isDirty: true,
    }));
    get().updateBOM(id);
    get().invalidateSolarAnalysis();
  },
  updateBOM: (subArrayId) => {
    const s = get();
    const subArray = s.subArrays.find(sa => sa.id === subArrayId);
    if (!subArray) return;
    const moduleSpec = MODULE_DATABASE.find(m => m.id === subArray.moduleSpecId);
    if (!moduleSpec) return;
    const roof = s.roofs.find(r => r.id === subArray.roofId);
    const baseElevationM = roof ? (roof.baseHeight || 0) + (roof.height ?? 3) + 0.2 : 0;
    const siteLat = s.locationData?.lat ?? s.projectOrigin?.lat ?? s.latitude;
    const siteLng = s.locationData?.lng ?? s.projectOrigin?.lng;
    const terrain = s.siteTerrain?.slopePercent > 0 ? s.siteTerrain : undefined;
    const terrainSampler = s.demSurface ? (x: number, z: number) => s.demSurface.elevationAt(x, z) : undefined;
    const assembly = generateStructure({ subArray, moduleSpec, pxPerMeter: s.pxPerMeter, baseElevationM, siteLat, siteLng, roof, terrain, terrainSampler });
    set(prev => ({
      bomResults: { ...prev.bomResults, [subArrayId]: assembly.bom },
    }));
  },

  // ─── Modules ─────────────────────────────────────────────────────────────

  addModuleToSubArray: (subArrayId, mod) => {
    get().pushHistory();
    set(s => ({
      subArrays: s.subArrays.map(sa =>
        sa.id === subArrayId
          ? { ...sa, modules: [...sa.modules, mod] }
          : sa
      ),
      isDirty: true,
    }));
    get().updateBOM(subArrayId);
    get().invalidateSolarAnalysis();
  },
  deleteModule: (subArrayId, moduleId) => {
    get().pushHistory();
    set(s => ({
      subArrays: s.subArrays.map(sa =>
        sa.id === subArrayId
          ? { ...sa, modules: sa.modules.filter(m => m.id !== moduleId) }
          : sa
      ),
      isDirty: true,
    }));
    get().updateBOM(subArrayId);
    get().invalidateSolarAnalysis();
  },
  deleteModules: (moduleIds) => {
    get().pushHistory();
    const idSet = new Set(moduleIds);
    set(s => ({
      subArrays: s.subArrays.map(sa => ({
        ...sa,
        modules: sa.modules.filter(m => !idSet.has(m.id)),
      })).filter(sa => sa.modules.length > 0),
      isDirty: true,
    }));
    get().invalidateSolarAnalysis();
  },

  // ─── Inverters ───────────────────────────────────────────────────────────

  addInverter: (inv) => {
    get().pushHistory();
    set(s => ({ inverters: [...s.inverters, inv], isDirty: true }));
    get().invalidateSolarAnalysis();
  },
  updateInverter: (id, updates) => {
    get().pushHistory();
    set(s => ({
      inverters: s.inverters.map(i => i.id === id ? { ...i, ...updates } : i),
      isDirty: true,
    }));
    get().invalidateSolarAnalysis();
  },
  deleteInverter: (id) => {
    get().pushHistory();
    set(s => ({
      inverters: s.inverters.filter(i => i.id !== id),
      isDirty: true,
    }));
    get().invalidateSolarAnalysis();
  },
  addStringToInverter: (inverterId, str) => {
    get().pushHistory();
    set(s => ({
      inverters: s.inverters.map(i =>
        i.id === inverterId
          ? { ...i, strings: [...i.strings, str] }
          : i
      ),
      isDirty: true,
    }));
  },
  autoStringModules: (options) => {
    const { inverters, subArrays, projectConfig } = get();
    if (subArrays.length === 0) {
      alert("Please place some solar modules first.");
      return;
    }
    
    // Determine the starting inverter lineup based on user selection
    let newInverters = [...inverters].map(inv => ({ ...inv, strings: [] as DesignString[] }));
    let targetInverterIndex = 0;
    
    if (options && options.inverterId !== 'auto') {
      const existingIdx = newInverters.findIndex(inv => inv.id === options.inverterId);
      if (existingIdx !== -1) {
        // Reorder so the selected inverter is first
        const selected = newInverters.splice(existingIdx, 1)[0];
        newInverters.unshift(selected);
      } else {
        // It's a database ID. Spawn a new one.
        const spec = INVERTER_DATABASE.find(s => s.id === options.inverterId);
        if (spec) {
           const newInv = {
             id: uid(),
             inverterSpecId: spec.id,
             x: subArrays[0].modules[0]?.x || 0,
             y: (subArrays[0].modules[0]?.y || 0) + 40,
             quantity: 1,
             strings: []
           };
           newInverters.unshift(newInv);
        }
      }
    } else {
      const totalSysKw = subArrays.reduce((sum, sa) => {
        const sp = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId) || MODULE_DATABASE[0];
        return sum + (sa.modules.length * (sp?.wattage || 400)) / 1000;
      }, 0);
      const bestSpec = getBestInverterForSystem(totalSysKw, projectConfig?.type);
      const currentTotalInvKw = inverters.reduce((sum, inv) => {
        const sp = INVERTER_DATABASE.find(s => s.id === inv.inverterSpecId);
        return sum + ((sp?.capacityKw || 0) * (inv.quantity || 1));
      }, 0);
      if (inverters.length === 0 || currentTotalInvKw < totalSysKw * 0.5 || inverters.some(i => {
        const sp = INVERTER_DATABASE.find(s => s.id === i.inverterSpecId);
        return (sp?.capacityKw || 0) < Math.min(20, totalSysKw / 10);
      })) {
        newInverters = [{
          id: inverters[0]?.id || uid(),
          inverterSpecId: bestSpec.id,
          x: subArrays[0]?.modules[0]?.x || 0,
          y: (subArrays[0]?.modules[0]?.y || 0) + 40,
          quantity: 1,
          strings: []
        }];
      }
    }

    const allModules: {id: string, x: number, y: number, spec: any, orientation: string, tilt: number, azimuth: number}[] = [];
    subArrays.forEach(sa => {
      const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
      if (spec) {
        const sortedModules = [...sa.modules].sort((a, b) => {
          if (a.row !== b.row) return a.row - b.row;
          return a.row % 2 === 0 ? a.col - b.col : b.col - a.col;
        });
        const roof = get().roofs.find(r => r.id === sa.roofId);
        const mountingConfig = sa.mountingConfig || { tilt: 0, azimuth: 180 };
        const tilt = mountingConfig.tilt || roof?.tilt || 0;
        const azimuth = mountingConfig.azimuth || roof?.azimuth || 180;

        sortedModules.forEach(m => allModules.push({
          id: m.id,
          x: m.x,
          y: m.y,
          spec, 
          orientation: sa.orientation, 
          tilt, 
          azimuth
        }));
      }
    });

    const isSameGroup = (a: typeof allModules[number], b: typeof allModules[number]) => options?.orientation !== 'single'
      || (a.orientation === b.orientation && Math.abs(a.tilt - b.tilt) <= 1 && Math.abs(a.azimuth - b.azimuth) <= 1);

    let moduleIndex = 0;
    let unwiredCount = 0;
    let needsMoreInverters = false;
    do {
      needsMoreInverters = false;
      while (moduleIndex < allModules.length && targetInverterIndex < newInverters.length) {
        let currentInverter = newInverters[targetInverterIndex];
        let invSpec = INVERTER_DATABASE.find(s => s.id === currentInverter.inverterSpecId);
        
        if (!invSpec) {
          targetInverterIndex++;
          continue;
        }

        let dcCapacityW = invSpec.capacityKw * 1000 * 1.5; 
        let currentInverterW = 0;
        
        let currentMppt = 0;

        while (moduleIndex < allModules.length && currentInverterW < dcCapacityW) {
          // Panels that may share strings, from here on
          const baseMod = allModules[moduleIndex];
          let groupSize = 1;
          while (moduleIndex + groupSize < allModules.length && isSameGroup(allModules[moduleIndex + groupSize], baseMod)) groupSize++;

          const minStr = shortestString(invSpec, baseMod.spec);

          // The longest string the inverter allows, and the longest its remaining power allows
          let longest = 0;
          let withinPower = 0;
          let winterVocTotal = 0;
          let vmppTotal = 0;
          let stringW = 0;
          while (longest < Math.min(groupSize, invSpec.maxString)) {
            const { spec } = allModules[moduleIndex + longest];
            winterVocTotal += spec.voc * (1 + spec.tempCoeffVoc * (-10 - 25));
            vmppTotal += spec.vmpp;
            stringW += spec.wattage;
            if (winterVocTotal > Math.min(invSpec.maxInputVoltage * 0.95, dcSystemVoltage(invSpec.maxInputVoltage))) break;
            // Keep STC string Vmpp inside the MPPT tracking window when known.
            if (invSpec.maxMpptVoltage && vmppTotal > invSpec.maxMpptVoltage) break;
            longest++;
            if (stringW <= dcCapacityW - currentInverterW || longest <= minStr) withinPower = longest;
          }

          // Too few panels for a string: the inverter could not use them, so they stay unwired
          if (longest < minStr) {
            unwiredCount += groupSize;
            moduleIndex += groupSize;
            continue;
          }

          let wanted = withinPower;
          // If equal stringing, try to balance
          if (options?.method === 'equal' && groupSize > wanted) {
            const possibleStrings = Math.min(invSpec.mpptCount - currentMppt, Math.floor(groupSize / minStr));
            if (possibleStrings > 1) wanted = Math.floor(Math.min(groupSize, possibleStrings * wanted) / possibleStrings);
          }

          const stringSize = stringLengthFor(groupSize, wanted, minStr, longest);
          const stringModules = allModules.slice(moduleIndex, moduleIndex + stringSize);
          moduleIndex += stringSize;
          currentInverter.strings.push({
            id: uid(),
            inverterPlacementId: currentInverter.id,
            mpptIndex: currentMppt,
            moduleIds: stringModules.map(m => m.id),
            wireSize: 4
          });
          currentInverterW += stringModules.reduce((sum, m) => sum + m.spec.wattage, 0);
          currentMppt = (currentMppt + 1) % invSpec.mpptCount;
        }

        targetInverterIndex++;
      }

      if (moduleIndex < allModules.length) {
         const remainingW = allModules.slice(moduleIndex).reduce((sum, m) => sum + m.spec.wattage, 0);
         const requiredKw = (remainingW / 1000).toFixed(1);
         
         const lastInv = newInverters.length > 0 ? newInverters[newInverters.length - 1] : null;
         
         // Prioritize selected inverter if we need to spawn more
         let templateSpecId = lastInv?.inverterSpecId;
         if (options && options.inverterId !== 'auto') {
             const manualSpec = INVERTER_DATABASE.find(s => s.id === options.inverterId);
             if (manualSpec) templateSpecId = manualSpec.id;
         } else {
             const totalSysKw = allModules.reduce((sum, m) => sum + (m.spec.wattage || 400), 0) / 1000;
             const bestSpec = getBestInverterForSystem(totalSysKw, projectConfig?.type);
             const curSpec = INVERTER_DATABASE.find(s => s.id === templateSpecId);
             if (!curSpec || curSpec.capacityKw < totalSysKw / 10) {
               templateSpecId = bestSpec.id;
             }
         }
         if (!templateSpecId) templateSpecId = projectConfig?.defaultInverterId || INVERTER_DATABASE[0].id;
         
         const templateSpec = INVERTER_DATABASE.find(s => s.id === templateSpecId);

           if (templateSpec) {
             const dcCapacityKw = templateSpec.capacityKw * 1.5;
             const invertersNeeded = Math.ceil(parseFloat(requiredKw) / dcCapacityKw);
             
             const baseLastInvX = lastInv?.x || (allModules[0]?.x || 0);
             const baseLastInvY = lastInv?.y || ((allModules[0]?.y || 0) + 40);
             const startX = lastInv ? baseLastInvX + 25 : baseLastInvX;
             const startY = baseLastInvY;
             const MAX_COLS = 8;
             
             for (let i = 0; i < invertersNeeded; i++) {
               const col = i % MAX_COLS;
               const row = Math.floor(i / MAX_COLS);
               newInverters.push({
                 id: uid(),
                 inverterSpecId: templateSpecId!,
                 x: startX + col * 20,
                 y: startY + row * 20,
                 quantity: 1,
                 strings: []
               });
             }
           needsMoreInverters = true;
         } else {
           alert("Not enough inverter capacity! Please add more inverters.");
           break;
         }
      }
    } while (needsMoreInverters);

    if (unwiredCount === allModules.length) {
      message.warning('These panels cannot make a string for this inverter. Add panels, or choose another inverter.', 8);
      return;
    }
    if (unwiredCount > 0) {
      message.warning(`${unwiredCount} ${unwiredCount === 1 ? 'panel is' : 'panels are'} not wired: too few together to make a string. `
        + 'Add panels beside them, remove them, or let panels that face different ways share a string.', 10);
    }

    // Inverters added here that got no panels are not needed
    const placedIds = new Set(inverters.map(inv => inv.id));
    get().pushHistory();
    set({ inverters: newInverters.filter(inv => inv.strings.length > 0 || placedIds.has(inv.id)), isDirty: true });
    get().invalidateSolarAnalysis();
  },

  // ─── Dimensions ──────────────────────────────────────────────────────────

  addDimension: (dim) => {
    get().pushHistory();
    set(s => ({ dimensions: [...s.dimensions, dim], isDirty: true }));
  },
  deleteDimension: (id) => {
    get().pushHistory();
    set(s => ({
      dimensions: s.dimensions.filter(d => d.id !== id),
      isDirty: true,
    }));
  },

  // ─── Text blocks ─────────────────────────────────────────────────────────

  addTextBlock: (tb) => {
    get().pushHistory();
    set(s => ({ textBlocks: [...s.textBlocks, tb], isDirty: true }));
  },
  updateTextBlock: (id, updates) => {
    get().pushHistory();
    set(s => ({
      textBlocks: s.textBlocks.map(tb => tb.id === id ? { ...tb, ...updates } : tb),
      isDirty: true,
    }));
  },
  deleteTextBlock: (id) => {
    get().pushHistory();
    set(s => ({
      textBlocks: s.textBlocks.filter(tb => tb.id !== id),
      isDirty: true,
    }));
  },

  // ─── Layers ──────────────────────────────────────────────────────────────

  setLayerVisibility: (layer, visible) => set(s => ({
    layers: { ...s.layers, [layer]: visible },
  })),

  // ─── Solar access ────────────────────────────────────────────────────────

  setSolarAccess: (result) => {
    if (result.success) {
      set({ solarAccess: result.data, solarAccessError: null, solarAccessStale: false });
    } else {
      // TypeScript isn't narrowing `result` to the failure variant in this
      // branch, so pin it explicitly with Extract. Safe: we're inside the
      // `success === false` branch. Pure type-level fix, no runtime change.
      const { error } = result as Extract<SolarAccessResult, { success: false }>;
      set(s => ({ solarAccessError: error, solarAccessStale: Object.keys(s.solarAccess).length > 0 }));
    }
  },
  clearSolarAccessError: () => set({ solarAccessError: null }),
  setSolarAccessRun: (v) => set({ solarAccessRun: v }),
  setShowIrradianceMap: (v) => set(s => ({
    showIrradianceMap: v,
    irradianceMap: { ...s.irradianceMap, enabled: v },
  })),

  invalidateSolarAnalysis: () => {
    const s = get();
    // Nothing to refresh until an analysis has been run/displayed at least once.
    const hasResults = s.solarAccessRun || s.irradianceMap.enabled ||
      Object.keys(s.solarAccess).length > 0 || Object.keys(s.roofHeatmaps).length > 0;
    if (!hasResults) return;
    set({ solarAccessStale: true });
    if (solarRecomputeTimer) clearTimeout(solarRecomputeTimer);
    const schedule = (delayMs: number) => {
      solarRecomputeTimer = setTimeout(() => {
        solarRecomputeTimer = null;
        // A run is in flight — retry shortly so we recompute with the final scene.
        if (get().solarAnalysisComputing) { schedule(500); return; }
        get().runSolarAnalysis();
      }, delayMs);
    };
    schedule(800);
  },

  runSolarAnalysis: async () => {
    const s = get();
    if (s.solarAnalysisComputing) return;
    set({ solarAnalysisComputing: true });
    try {
      const lat = s.locationData?.lat ?? s.projectOrigin?.lat ?? s.latitude ?? 28.6139;
      const lng = s.locationData?.lng ?? s.projectOrigin?.lng ?? 77.2090;

      const { generateRoofGridPoints, calculateShadingForPoints, calculateModuleSolarAccess, buildModuleOccludersForHeatmap } =
        await import('../engine/ShadingEngine');

      // Roof top-surface height per roof (for module elevation).
      const roofZById: Record<string, number> = {};
      for (const roof of s.roofs) {
        roofZById[roof.id] = (roof.baseHeight || 0) + (roof.height ?? 3) + 0.2;
      }

      // Obstructions sit ON their roof in the 3D scene, so give the shading
      // engine the same base elevation. Without this, a 0.6 m chimney occludes
      // z 0–0.6 m while the roof surface is at ~3.2 m — it could never cast a
      // shadow on the map. Ground objects (no roof) keep base 0.
      const obstructionsWithBase = s.obstructions.map(o => {
        if ((o as any).baseHeight !== undefined) return o;
        const roofZ = roofZById[o.roofId];
        return roofZ !== undefined ? ({ ...o, baseHeight: roofZ } as DesignObstruction) : o;
      });

      // Everything that casts shadows: drawn obstructions + inverter bodies.
      const occluderObstructions = [...obstructionsWithBase, ...inverterOccluderObstructions(s)];

      // 1. Per-module solar access.
      // Computed entirely client-side in the shading Web Worker. The previous
      // implementation first POSTed to /api/solar-engine/shading-report, which
      // doesn't exist in this app, so it ALWAYS failed and burned ~6s of
      // exponential-backoff retries before falling back to this same worker.
      // We now call the worker directly — same result, no dead network round-trip.
      const allModules = s.subArrays.flatMap(sa => {
        const baseZ = roofZById[sa.roofId] ?? 3.2;
        const z = baseZ + (sa.mountHeight || 0);
        const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
        // Carry module geometry so the worker builds tilted-quad occluders for
        // inter-row self-shading (true polygon obstruction footprints are
        // handled automatically inside the shading geometry).
        return sa.modules.map(m => ({
          id: m.id, x: m.x, y: m.y, z,
          tiltDeg: sa.tilt,
          azimuthDeg: sa.azimuth,
          lengthM: spec ? spec.lengthMm / 1000 : undefined,
          widthM: spec ? spec.widthMm / 1000 : undefined,
          orientation: sa.orientation,
        }));
      });

      if (allModules.length > 0) {
        try {
          const localAccess = await calculateModuleSolarAccess(
            allModules, occluderObstructions, lat, lng, s.pxPerMeter,
            3.2, undefined, s.energyOptions.skyViewFactor,
          );
          get().setSolarAccess({ success: true, data: localAccess });
        } catch (e: any) {
          get().setSolarAccess({
            success: false,
            error: { type: 'invalid_response', message: `Solar access calculation failed: ${e.message}` },
          });
        }
      } else {
        set({ solarAccess: {}, solarAccessStale: false });
      }

      // 2. Per-roof shading heatmaps. Module quads are occluders here too, so
      // panels and inter-row shadows darken the roof map like obstructions do.
      const moduleOccluders = buildModuleOccludersForHeatmap(allModules, s.pxPerMeter);
      const allHeatmaps: Record<string, any> = { ...get().roofHeatmaps };
      for (const roof of s.roofs) {
        if (get().solarAccessStale) break; // the design changed meanwhile, so this map would be thrown away
        // Every 25 cm, or 50 cm on a large roof: there the difference can't be seen, and it is four times the work
        const isLarge = polygonArea(roof.vertices) / (s.pxPerMeter * s.pxPerMeter) > 300;
        const pts = generateRoofGridPoints(roof, s.pxPerMeter, isLarge);
        if (pts.length === 0) continue;
        const shadingRes = await calculateShadingForPoints(
          pts, occluderObstructions, lat, lng, roof.tilt || 0, roof.azimuth || 180, s.pxPerMeter,
          undefined, moduleOccluders, s.energyOptions.skyViewFactor,
        );
        allHeatmaps[roof.id] = shadingRes;
      }
      set({ roofHeatmaps: allHeatmaps });
    } catch (e) {
      console.error('runSolarAnalysis failed', e);
    } finally {
      set({ solarAnalysisComputing: false });
    }
  },

  // ─── Location ────────────────────────────────────────────────────────────

  setLocationData: (data) => {
    set({
      locationData: data,
      projectOrigin: data ? { lat: data.lat, lng: data.lng, alt: data.elevation } : null,
      // Keep the energy model's latitude in sync with the real site.
      ...(data ? { latitude: data.lat, isDirty: true } : {}),
    });
    get().pushHistory();
    // Auto-fetch site solar resource so energy yields reflect real irradiance.
    if (data) {
      get().fetchSiteWeather().catch(() => { /* falls back to default profile */ });
    }
  },
  setProjectOrigin: (origin) => {
    set({ projectOrigin: origin });
    get().pushHistory();
  },
  setProjectConfig: (config) => {
    set({ projectConfig: config, isDirty: true });
  },
  setAnnualConsumptionKwh: (kwh) => set({ annualConsumptionKwh: kwh, isDirty: true }),
  setFinanceOptions: (updates) => set(s => ({ financeOptions: { ...s.financeOptions, ...updates }, isDirty: true })),
  setSiteTerrain: (t) => {
    set(s => ({ siteTerrain: { ...s.siteTerrain, ...t } }));
    // Re-derive structure BOMs for ground-mount subarrays with the new slope.
    for (const sa of get().subArrays) get().updateBOM(sa.id);
  },
  importDEM: (fileText, fileName) => {
    try {
      const samples = parseElevationCsv(fileText);
      if (samples.length < 3) {
        return { ok: false, message: `Only ${samples.length} elevation points parsed — need at least 3 for a surface.` };
      }
      const surface = new TerrainSurface(samples);
      const stats = surface.stats();
      set({ demSurface: surface, demInfo: { sampleCount: surface.sampleCount, reliefM: Math.round(stats.reliefM * 100) / 100, fileName } });
      for (const sa of get().subArrays) get().updateBOM(sa.id);
      return { ok: true, message: `Imported ${surface.sampleCount} elevation points (${surface.triangleCount} triangles, ${Math.round(stats.reliefM * 100) / 100}m relief).` };
    } catch (e: any) {
      return { ok: false, message: e?.message || 'Failed to parse elevation file.' };
    }
  },
  clearDEM: () => {
    set({ demSurface: null, demInfo: null });
    for (const sa of get().subArrays) get().updateBOM(sa.id);
  },
  setEnergyOptions: (opts) => set(s => ({ energyOptions: { ...s.energyOptions, ...opts } })),
  setBessConfig: (c) => set(s => ({ bessConfig: { ...s.bessConfig, ...c } })),
  updateEarthingConfig: (c) => set(s => ({ earthingConfig: { ...s.earthingConfig, ...c } })),
  updateLightningConfig: (c) => set(s => ({ lightningConfig: { ...s.lightningConfig, ...c } })),
  updateMvConfig: (c) => set(s => ({ mvConfig: { ...s.mvConfig, ...c } })),
  updateCivilConfig: (c) => set(s => ({ civilConfig: { ...s.civilConfig, ...c } })),
  updateDocControl: (c) => set(s => ({ docControl: { ...s.docControl, ...c } })),

  // ─── Sun simulation ──────────────────────────────────────────────────────

  setSunSimulation: (updates) => set(s => ({
    sunSimulation: { ...s.sunSimulation, ...updates },
  })),

  toggleSunSimulation: () => set(s => ({
    sunSimulation: { ...s.sunSimulation, enabled: !s.sunSimulation.enabled },
  })),

  updateSunPosition: () => {
    const s = get();
    if (!s.locationData) return;

    // Import will be done in component
    // This is a placeholder - actual calculation happens in component
    set(s => ({
      sunSimulation: {
        ...s.sunSimulation,
        // sunAzimuth and sunElevation will be updated by component
      },
    }));
  },

  // ─── Irradiance map ──────────────────────────────────────────────────────

  setIrradianceMap: (updates) => set(s => {
    const irradianceMap = { ...s.irradianceMap, ...updates };
    return {
      irradianceMap,
      showIrradianceMap: updates.enabled ?? s.showIrradianceMap,
    };
  }),

  toggleIrradianceMap: () => {
    const s = get();
    const nextVal = !s.irradianceMap.enabled;
    set({
      showIrradianceMap: nextVal,
      irradianceMap: { ...s.irradianceMap, enabled: nextVal },
    });
    if (nextVal && (Object.keys(s.solarAccess).length === 0 || s.solarAccessStale)) {
      get().runSolarAnalysis();
    }
  },

  // ─── Energy results ──────────────────────────────────────────────────────

  setEnergyResults: (results) => set(s => ({
    energyResults: { ...s.energyResults, ...results },
  })),

  // ─── Canvas UI ───────────────────────────────────────────────────────────

  setCanvasUI: (updates) => set(s => ({
    canvasUI: { ...s.canvasUI, ...updates },
  })),

  updateCursorPosition: (x, y) => set({ cursor: { x, y } }),

  // ─── Delete selected ──────────────────────────────────────────────────────

  deleteSelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    get().pushHistory();

    const idSet = new Set(s.selectedIds);

    set(prev => ({
      roofs: prev.roofs.filter(r => !idSet.has(r.id)),
      obstructions: prev.obstructions.filter(o => !idSet.has(o.id)),
      subArrays: prev.subArrays.map(sa => ({
        ...sa,
        modules: sa.modules.filter(m => !idSet.has(m.id)),
      })).filter(sa => sa.modules.length > 0 || !idSet.has(sa.id)),
      inverters: prev.inverters.filter(i => !idSet.has(i.id)),
      dimensions: prev.dimensions.filter(d => !idSet.has(d.id)),
      textBlocks: prev.textBlocks.filter(tb => !idSet.has(tb.id)),
      selectedIds: [],
      selectedType: null,
      isDirty: true,
    }));
    get().invalidateSolarAnalysis();
  },

  // ─── Clipboard ───────────────────────────────────────────────────────────

  copySelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const items: ClipboardItem[] = [];

    for (const id of s.selectedIds) {
      // Check modules first
      for (const sa of s.subArrays) {
        const mod = sa.modules.find(m => m.id === id);
        if (mod) {
          items.push({ type: 'module', data: { ...mod, subArrayId: sa.id }, originalPosition: { x: mod.x, y: mod.y } });
        }
      }
      // Obstructions
      const obs = s.obstructions.find(o => o.id === id);
      if (obs) {
        items.push({ type: 'obstruction', data: { ...obs }, originalPosition: obs.center || (obs.vertices[0] ?? { x: 0, y: 0 }) });
      }
      // Text blocks
      const tb = s.textBlocks.find(t => t.id === id);
      if (tb) {
        items.push({ type: 'textBlock', data: { ...tb }, originalPosition: { x: tb.x, y: tb.y } });
      }
    }

    set({ clipboard: items });
  },

  paste: () => {
    const s = get();
    if (s.clipboard.length === 0) return;
    get().pushHistory();

    const offset = 20;
    for (const item of s.clipboard) {
      if (item.type === 'module') {
        const newMod: DesignModule = {
          ...item.data,
          id: uid(),
          x: item.data.x + offset,
          y: item.data.y + offset,
        };
        const sa = s.subArrays.find(sa => sa.id === item.data.subArrayId);
        if (sa) {
          get().addModuleToSubArray(sa.id, newMod);
        }
      }
      if (item.type === 'textBlock') {
        get().addTextBlock({
          ...item.data,
          id: uid(),
          x: item.data.x + offset,
          y: item.data.y + offset,
        });
      }
      if (item.type === 'obstruction') {
        get().addObstruction({
          ...item.data,
          id: uid(),
          vertices: item.data.vertices.map((v: Point2D) => ({ x: v.x + offset, y: v.y + offset })),
          center: item.data.center ? { x: item.data.center.x + offset, y: item.data.center.y + offset } : undefined,
        });
      }
    }

    set({ lastPasteOffset: { x: offset, y: offset }, isDirty: true });
  },

  setPasteMode: (mode) => set({ pasteMode: mode }),

  duplicateElement: () => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    // Copy the current selection, then immediately paste it (offset clone).
    get().copySelected();
    get().paste();
  },

  // ─── Undo / Redo ─────────────────────────────────────────────────────────

  // Called before each change: `history` holds the states to go back to, `future` the undone ones
  pushHistory: () => {
    const s = get();
    set({ history: [...s.history, snapshotDesign(s)].slice(-50), future: [] });
  },

  undo: () => {
    const s = get();
    const previous = s.history[s.history.length - 1];
    if (!previous) return;
    set({ ...previous, history: s.history.slice(0, -1), future: [...s.future, snapshotDesign(s)], isDirty: true });
    get().invalidateSolarAnalysis();
  },

  redo: () => {
    const s = get();
    const next = s.future[s.future.length - 1];
    if (!next) return;
    set({ ...next, history: [...s.history, snapshotDesign(s)], future: s.future.slice(0, -1), isDirty: true });
    get().invalidateSolarAnalysis();
  },

  // ─── Save / Load ─────────────────────────────────────────────────────────

  saveDesign: async ({ quiet = false } = {}) => {
    const session = designSession;
    let s = get();
    // One save at a time: two first saves at once would store the design twice
    while (saving) {
      const savedId = await saving;
      s = session === designSession ? get() : { ...s, projectId: s.projectId ?? savedId };
    }
    if (!useAuthStore.getState().accessToken) {
      if (!quiet) message.warning('Sign in to save this design');
      return null;
    }
    const lat = s.locationData?.lat ?? s.projectOrigin?.lat;
    const lng = s.locationData?.lng ?? s.projectOrigin?.lng;
    if (lat === undefined || lng === undefined) {
      if (!quiet) message.warning('Choose the site location first, then save');
      return null;
    }

    saving = api
      .post('/solar-projects', {
        id: s.projectId,
        leadId: s.leadId,
        name: s.projectName || undefined,
        lat,
        lng,
        designData: getSavedDesign(s),
      })
      .then(({ data }) => {
        const project = data.data.project;
        if (session === designSession) {
          const now = get();
          const changedMeanwhile = SAVED_FIELDS.some((key) => now[key] !== s[key]);
          set({
            projectId: project.id,
            projectName: project.name,
            isDirty: changedMeanwhile,
            saveFailed: false,
            lastSaved: new Date().toISOString(),
          });
        }
        if (!quiet) message.success('Design saved');
        return project.id as string;
      })
      .catch((err) => {
        if (session === designSession) set({ saveFailed: true });
        message.error({ key: 'design-save', content: errorText(err, 'The design was not saved. Please try again.') });
        return null;
      })
      .finally(() => {
        saving = null;
      });
    return saving;
  },

  loadDesign: async (designId) => {
    const session = designSession;
    try {
      const { data } = await api.get(`/solar-projects/${designId}`);
      if (session !== designSession) return false;
      const project = data.data.project;
      const { summary: _summary, leadId, ...design } = project.designData;
      set({
        ...design,
        leadId: leadId ?? null,
        projectId: project.id,
        projectName: project.name,
        latitude: project.lat,
        projectOrigin: { lat: project.lat, lng: project.lng, alt: design.locationData?.elevation ?? 0 },
        roofHeatmaps: {},
        solarAccessStale: false,
        isDirty: false,
        saveFailed: false,
        history: [],
        future: [],
      });
      // Weather and the parts list are worked out again rather than stored
      get().fetchSiteWeather().catch(() => { /* falls back to the default profile */ });
      for (const sa of get().subArrays) get().updateBOM(sa.id);
      return true;
    } catch (err) {
      if (session === designSession) message.error(errorText(err, 'This design could not be opened. Please try again.'));
      return false;
    }
  },

  startDesign: (lead) => {
    designSession += 1;
    if (solarRecomputeTimer) clearTimeout(solarRecomputeTimer);
    set({
      ...useDesignStore.getInitialState(),
      leadId: lead?.id ?? null,
      projectName: lead ? `${lead.name} - 3D design` : '',
    });
  },

  exportJSON: () => {
    const s = get();
    return JSON.stringify(Object.fromEntries(SAVED_FIELDS.map(key => [key, s[key]])));
  },

  exportPVsystLayout: () => {
    const s = get();
    const rows = ['Module ID,X(m),Y(m),Z(m),Azimuth,Tilt,String ID,Inverter ID'];
    s.subArrays.forEach(sa => {
       const tilt = sa.tilt || 15;
       const azimuth = sa.azimuth || 180;
       sa.modules.forEach(mod => {
          let strId = '';
          let invId = '';
          s.inverters.forEach(inv => {
             inv.strings.forEach((str, strIdx) => {
                if (str.moduleIds.includes(mod.id)) {
                   strId = str.id || `String_${strIdx}`;
                   invId = inv.id;
                }
             });
          });
          const xM = mod.x / s.pxPerMeter;
          const yM = mod.y / s.pxPerMeter;
          // Interpolate terrain elevation if exists, otherwise 0
          let zM = 0;
          if (s.elevationMarkers.length > 0) {
              // Basic inverse distance weighting
              let num = 0;
              let den = 0;
              s.elevationMarkers.forEach(em => {
                  const dx = (mod.x - em.x) / s.pxPerMeter;
                  const dy = (mod.y - em.y) / s.pxPerMeter;
                  const dist = Math.sqrt(dx*dx + dy*dy);
                  if (dist < 0.1) { zM = em.elevationM; return; }
                  const w = 1 / (dist * dist);
                  num += em.elevationM * w;
                  den += w;
              });
              if (den > 0 && zM === 0) zM = num / den;
          }
          rows.push(`${mod.id},${xM.toFixed(3)},${yM.toFixed(3)},${zM.toFixed(3)},${azimuth},${tilt},${strId},${invId}`);
       });
    });
    return rows.join('\\n');
  },

  importJSON: (json) => {
    try {
      const data = JSON.parse(json);
      if (!Array.isArray(data?.roofs) || !Array.isArray(data.subArrays) || !Array.isArray(data.inverters)) return false;
      get().pushHistory();
      // Only the fields of a design, so a file can't replace anything else in the studio
      set({
        ...Object.fromEntries(SAVED_FIELDS.filter(key => data[key] !== undefined).map(key => [key, data[key]])),
        ...(data.locationData ? {
          latitude: data.locationData.lat,
          projectOrigin: { lat: data.locationData.lat, lng: data.locationData.lng, alt: data.locationData.elevation ?? 0 },
        } : {}),
        roofHeatmaps: {},
        isDirty: true,
      });
      if (data.locationData) void get().fetchSiteWeather().catch(() => { /* falls back to the default profile */ });
      for (const sa of get().subArrays) get().updateBOM(sa.id);
      get().invalidateSolarAnalysis();
      return true;
    } catch (e) {
      console.error('Failed to import JSON', e);
      return false;
    }
  },
}));

// Dev-only: expose the store for debugging from the browser console.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__designStore = useDesignStore;
}
