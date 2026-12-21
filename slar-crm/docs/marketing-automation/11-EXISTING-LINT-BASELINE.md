# Existing lint baseline

Accepted for Phase 1B only. Frontend lint fails. Backend lint passes with warnings. Paths relative to slar-crm.

## backend

Command `npm.cmd run lint --workspace=backend`. 16 diagnostics. 0 additions and 0 removals compared with Phase 1A.

File | Line and column | Severity | Rule | Message
---|---|---|---|---
backend/src/controllers/ai-voice-agent.controller.ts | 7:8 | warning | @typescript-eslint/no-unused-vars | 'path' is defined but never used. Allowed unused vars must match /^_/u
backend/src/services/ai-voice-agent.service.ts | 109:13 | warning | @typescript-eslint/no-unused-vars | 'response' is assigned a value but never used. Allowed unused vars must match /^_/u
backend/src/services/ai-voice-agent.service.ts | 162:13 | warning | @typescript-eslint/no-unused-vars | 'response' is assigned a value but never used. Allowed unused vars must match /^_/u
backend/src/services/ai-voice-agent.service.ts | 316:22 | warning | @typescript-eslint/no-unused-vars | 'status' is assigned a value but never used. Allowed unused vars must match /^_/u
backend/src/services/ai-voice-agent.service.ts | 346:31 | warning | @typescript-eslint/no-unused-vars | 'transcript' is defined but never used. Allowed unused args must match /^_/u
backend/src/services/ai-voice-agent.service.ts | 390:55 | warning | @typescript-eslint/no-unused-vars | 'analysis' is defined but never used. Allowed unused args must match /^_/u
backend/src/services/ai-voice-agent.service.ts | 417:31 | warning | @typescript-eslint/no-unused-vars | 'dealerId' is assigned a value but never used. Allowed unused vars must match /^_/u
backend/src/services/solar-engine/solar-calculator.ts | 86:7 | warning | @typescript-eslint/no-unused-vars | 'DELHI_MONTHLY_PSH' is assigned a value but never used. Allowed unused vars must match /^_/u
backend/src/services/solar-engine/solar-calculator.ts | 109:7 | warning | @typescript-eslint/no-unused-vars | 'PM_SURYA_GHAR_SLABS' is assigned a value but never used. Allowed unused vars must match /^_/u
backend/src/services/solar-engine/solar-calculator.ts | 182:49 | warning | @typescript-eslint/no-unused-vars | 'lat' is defined but never used. Allowed unused args must match /^_/u
backend/src/services/solar-engine/solar-calculator.ts | 276:7 | warning | @typescript-eslint/no-unused-vars | 'prevKw' is assigned a value but never used. Allowed unused vars must match /^_/u
backend/src/services/solar-engine/solar-engine.controller.ts | 3:10 | warning | @typescript-eslint/no-unused-vars | 'prisma' is defined but never used. Allowed unused vars must match /^_/u
backend/src/services/solar-engine/solar-engine.controller.ts | 10:3 | warning | @typescript-eslint/no-unused-vars | 'calculateSubsidy' is defined but never used. Allowed unused vars must match /^_/u
backend/src/services/solar-engine/solar-engine.controller.ts | 16:10 | warning | @typescript-eslint/no-unused-vars | 'SOLAR_PANELS' is defined but never used. Allowed unused vars must match /^_/u
backend/src/services/solar-engine/solar-engine.controller.ts | 17:10 | warning | @typescript-eslint/no-unused-vars | 'SOLAR_INVERTERS' is defined but never used. Allowed unused vars must match /^_/u
backend/src/services/solar-engine/solar-engine.controller.ts | 45:22 | warning | @typescript-eslint/no-unused-vars | 'monthlyBill' is assigned a value but never used. Allowed unused vars must match /^_/u

## frontend

Command `npm.cmd run lint --workspace=frontend`. 127 diagnostics. 0 additions and 0 removals compared with Phase 1A.

File | Line and column | Severity | Rule | Message
---|---|---|---|---
frontend/src/components/ScheduleVisitModal.tsx | 53:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a missing dependency: 'target'. Either include it or remove the dependency array
frontend/src/components/VisitOutcomeModal.tsx | 24:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a missing dependency: 'visit'. Either include it or remove the dependency array
frontend/src/components/deal/DealClosingModal.tsx | 117:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'proposals' and 'selected'. Either include them or remove the dependency array
frontend/src/components/proposal/ProposalChatbot.tsx | 64:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a missing dependency: 'messages.length'. Either include it or remove the dependency array
frontend/src/components/solar-designer/RoofMapper.tsx | 7:25 | warning | @typescript-eslint/no-unused-vars | 'InputNumber' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/RoofMapper.tsx | 7:38 | warning | @typescript-eslint/no-unused-vars | 'Select' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/RoofMapper.tsx | 7:72 | warning | @typescript-eslint/no-unused-vars | 'Divider' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/RoofMapper.tsx | 66:11 | warning | @typescript-eslint/no-unused-vars | 'activeSectionIdx' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/RoofMapper.tsx | 136:21 | warning | @typescript-eslint/no-unused-vars | 'setMapCenter' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/RoofMapper.tsx | 213:33 | warning | @typescript-eslint/no-unused-vars | 'idx' is defined but never used. Allowed unused args must match /^_/u
frontend/src/components/solar-designer/SLDDiagram.tsx | 31:9 | warning | @typescript-eslint/no-unused-vars | 'acSpd' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/SLDViewer.tsx | 24:9 | warning | @typescript-eslint/no-unused-vars | 'svgRef' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/Solar3DViewer.tsx | 2:28 | warning | @typescript-eslint/no-unused-vars | 'useThree' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/Solar3DViewer.tsx | 3:63 | warning | @typescript-eslint/no-unused-vars | 'ContactShadows' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/Solar3DViewer.tsx | 5:38 | warning | @typescript-eslint/no-unused-vars | 'Tag' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/Solar3DViewer.tsx | 5:43 | warning | @typescript-eslint/no-unused-vars | 'Select' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/Solar3DViewer.tsx | 5:51 | warning | @typescript-eslint/no-unused-vars | 'Tooltip' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/Solar3DViewer.tsx | 40:17 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-designer/Solar3DViewer.tsx | 48:19 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-designer/Solar3DViewer.tsx | 52:9 | warning | @typescript-eslint/no-unused-vars | 'parapetGeo' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/Solar3DViewer.tsx | 52:22 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-designer/Solar3DViewer.tsx | 137:15 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-designer/Solar3DViewer.tsx | 143:6 | warning | react-hooks/exhaustive-deps | React Hook useMemo has missing dependencies: 'indices' and 'vertices'. Either include them or remove the dependency array
frontend/src/components/solar-designer/Solar3DViewer.tsx | 390:9 | warning | @typescript-eslint/no-unused-vars | 'sunPos' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-designer/Solar3DViewer.tsx | 401:9 | warning | @typescript-eslint/no-unused-vars | 'avgShading' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 6:57 | warning | @typescript-eslint/no-unused-vars | 'Arrow' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 8:55 | warning | @typescript-eslint/no-unused-vars | 'DesignSubArray' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 9:38 | warning | @typescript-eslint/no-unused-vars | 'polygonArea' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 11:10 | warning | @typescript-eslint/no-unused-vars | 'runPlacement' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 11:24 | warning | @typescript-eslint/no-unused-vars | 'autoRowSpacingPx' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 207:6 | warning | react-hooks/exhaustive-deps | React Hook useCallback has missing dependencies: 'finishRoof', 'handleAddModule', and 'handleObstructionClick'. Either include them or remove the dependency array
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 213:40 | warning | @typescript-eslint/no-unused-vars | 'e' is defined but never used. Allowed unused args must match /^_/u
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 244:6 | warning | react-hooks/exhaustive-deps | React Hook useCallback has a missing dependency: 'store'. Either include it or remove the dependency array
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 303:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'finishObstruction' and 'finishRoof'. Either include them or remove the dependency array
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 309:6 | warning | react-hooks/exhaustive-deps | React Hook useCallback has a missing dependency: 'store'. Either include it or remove the dependency array
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 368:67 | warning | @typescript-eslint/no-unused-vars | 'e' is defined but never used. Allowed unused args must match /^_/u
frontend/src/components/solar-studio/canvas/DesignCanvas.tsx | 542:57 | warning | @typescript-eslint/no-unused-vars | 'i' is defined but never used. Allowed unused args must match /^_/u
frontend/src/components/solar-studio/engine/PlacementEngine.ts | 6:15 | warning | @typescript-eslint/no-unused-vars | 'pointInPolygon' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/engine/PlacementEngine.ts | 38:5 | warning | @typescript-eslint/no-unused-vars | 'tiltDeg' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/engine/ShadingEngine.worker.ts | 2:10 | warning | @typescript-eslint/no-unused-vars | 'DesignObstruction' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/engine/ShadingEngine.worker.ts | 2:29 | warning | @typescript-eslint/no-unused-vars | 'DesignRoof' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/engine/SolarAccessEngine.ts | 12:10 | warning | @typescript-eslint/no-unused-vars | 'calcSunPosition' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/engine/SolarAccessEngine.ts | 103:10 | warning | @typescript-eslint/no-unused-vars | 'isPointShaded' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/engine/SolarAccessEngine.ts | 131:7 | warning | @typescript-eslint/no-unused-vars | 'MONTHLY_GHI' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/engine/SolarAccessEngine.ts | 213:45 | warning | @typescript-eslint/no-unused-vars | 'i' is defined but never used. Allowed unused args must match /^_/u
frontend/src/components/solar-studio/engine/SolarEngine.ts | 56:7 | error | prefer-const | 'tst' is never reassigned. Use 'const' instead
frontend/src/components/solar-studio/panels/RightPanel.tsx | 30:7 | warning | @typescript-eslint/no-unused-vars | 'TREE_MODELS' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/panels/RightPanel.tsx | 230:10 | warning | @typescript-eslint/no-unused-vars | 'showFillModal' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/panels/SunPathPanel.tsx | 39:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a missing dependency: 'store'. Either include it or remove the dependency array
frontend/src/components/solar-studio/panels/SunPathPanel.tsx | 120:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'store', 'sunSimulation.day', 'sunSimulation.hour', 'sunSimulation.minute', and 'sunSimulation.month'. Either include them or remove the dependency array
frontend/src/components/solar-studio/panels/WireSizeCalculatorModal.tsx | 9:34 | warning | @typescript-eslint/no-unused-vars | 'WireSizeInput' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/solar-studio/store/designStore.ts | 631:13 | error | prefer-const | 'currentInverter' is never reassigned. Use 'const' instead
frontend/src/components/solar-studio/store/designStore.ts | 632:13 | error | prefer-const | 'invSpec' is never reassigned. Use 'const' instead
frontend/src/components/solar-studio/store/designStore.ts | 639:13 | error | prefer-const | 'dcCapacityW' is never reassigned. Use 'const' instead
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 413:17 | error | react-hooks/rules-of-hooks | React Hook "useDesignStore" is called conditionally. React Hooks must be called in the exact same order in every component render
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 485:20 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 485:67 | warning | react-hooks/exhaustive-deps | React Hook useMemo has a missing dependency: 'createExtrusion'. Either include it or remove the dependency array
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 488:20 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 488:66 | warning | react-hooks/exhaustive-deps | React Hook useMemo has a missing dependency: 'createExtrusion'. Either include it or remove the dependency array
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 491:26 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 656:20 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 662:40 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 669:20 | error | react-hooks/rules-of-hooks | React Hook "useRef" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 670:22 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 671:25 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 674:3 | error | react-hooks/rules-of-hooks | React Hook "useEffect" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 1572:17 | error | react-hooks/rules-of-hooks | React Hook "useMemo" is called conditionally. React Hooks must be called in the exact same order in every component render. Did you accidentally call a React Hook after an early return?
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 1761:6 | warning | react-hooks/exhaustive-deps | React Hook useMemo has a missing dependency: 'obs.vertices'. Either include it or remove the dependency array
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 1832:6 | warning | react-hooks/exhaustive-deps | React Hook useMemo has a missing dependency: 'obs.vertices'. Either include it or remove the dependency array
frontend/src/components/solar-studio/views/ThreeJSView.tsx | 1905:6 | warning | react-hooks/exhaustive-deps | React Hook useMemo has a missing dependency: 'obs.vertices'. Either include it or remove the dependency array
frontend/src/components/ui/Badge.tsx | 67:17 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/components/ui/PageHeaderContext.tsx | 34:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/components/ui/PageHeaderContext.tsx | 40:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/components/voice/VoiceTestInterface.tsx | 3:86 | warning | @typescript-eslint/no-unused-vars | 'CircularProgress' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/voice/VoiceTestInterface.tsx | 4:23 | warning | @typescript-eslint/no-unused-vars | 'PlayArrow' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/components/voice/VoiceTestInterface.tsx | 102:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'campaignId', 'handleDisconnect', 'openRouterKey', 'sarvamKey', and 'scriptTemplate'. Either include them or remove the dependency array
frontend/src/context/DealerContext.tsx | 59:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a missing dependency: 'fetchSettings'. Either include it or remove the dependency array
frontend/src/context/DealerContext.tsx | 68:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/admin/AdminSolarConfig.tsx | 235:22 | warning | @typescript-eslint/no-unused-vars | 'isLoading' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignDetailPage.tsx | 1:1 | error | @typescript-eslint/ban-ts-comment | Do not use "@ts-nocheck" because it alters compilation errors
frontend/src/pages/ai-voice/AIVoiceCampaignDetailPage.tsx | 32:17 | warning | @typescript-eslint/no-unused-vars | 'VisibilityIcon' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignDetailPage.tsx | 33:15 | warning | @typescript-eslint/no-unused-vars | 'DownloadIcon' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignDetailPage.tsx | 97:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'fetchCalls', 'fetchCampaign', and 'fetchStats'. Either include them or remove the dependency array
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 1:1 | error | @typescript-eslint/ban-ts-comment | Do not use "@ts-nocheck" because it alters compilation errors
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 17:3 | warning | @typescript-eslint/no-unused-vars | 'IconButton' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 18:3 | warning | @typescript-eslint/no-unused-vars | 'Table' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 19:3 | warning | @typescript-eslint/no-unused-vars | 'TableBody' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 20:3 | warning | @typescript-eslint/no-unused-vars | 'TableCell' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 21:3 | warning | @typescript-eslint/no-unused-vars | 'TableContainer' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 22:3 | warning | @typescript-eslint/no-unused-vars | 'TableHead' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 23:3 | warning | @typescript-eslint/no-unused-vars | 'TableRow' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 24:3 | warning | @typescript-eslint/no-unused-vars | 'Paper' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 25:3 | warning | @typescript-eslint/no-unused-vars | 'Tabs' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 26:3 | warning | @typescript-eslint/no-unused-vars | 'Tab' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/ai-voice/AIVoiceCampaignsPage.tsx | 33:12 | warning | @typescript-eslint/no-unused-vars | 'PhoneIcon' is defined but never used. Allowed unused vars must match /^_/u
frontend/src/pages/installation/InstallationMap.tsx | 100:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'start.lat' and 'start.lng'. Either include them or remove the dependency array. Outer scope values like 'window.google.maps' aren't valid dependencies because mutating them doesn't re-render the component
frontend/src/pages/installation/InstallationMap.tsx | 146:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'onRouteReady', 'sites', and 'start.label'. Either include them or remove the dependency array. If 'onRouteReady' changes too often, find the parent component that defines it and wrap that definition in useCallback
frontend/src/pages/installation/InstallationMap.tsx | 146:29 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a complex expression in the dependency array. Extract it to a separate variable so it can be statically checked
frontend/src/pages/installation/InstallationMap.tsx | 169:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'currentLoc' and 'navTarget'. Either include them or remove the dependency array
frontend/src/pages/installation/InstallationMap.tsx | 193:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a missing dependency: 'currentLoc'. Either include it or remove the dependency array
frontend/src/pages/installation/InstallationMap.tsx | 249:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'currentLoc', 'startLocation', and 'todaySites'. Either include them or remove the dependency array
frontend/src/pages/project-head/shared.tsx | 60:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/project-head/shared.tsx | 61:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/project-head/shared.tsx | 62:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/project-head/shared.tsx | 63:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/project-head/shared.tsx | 65:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/project-head/shared.tsx | 74:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/project-head/shared.tsx | 75:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/project-head/shared.tsx | 84:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/project-head/shared.tsx | 85:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/project-head/shared.tsx | 86:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/project-head/shared.tsx | 87:14 | warning | react-refresh/only-export-components | Fast refresh only works when a file only exports components. Use a new file to share constants or functions between components
frontend/src/pages/salesperson/LeadDetail.tsx | 132:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'lead' and 'setSearchParams'. Either include them or remove the dependency array
frontend/src/pages/salesperson/SolarDesigner.tsx | 108:7 | warning | @typescript-eslint/no-unused-vars | 'panelBrands' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/pages/salesperson/SolarDesigner.tsx | 109:7 | warning | @typescript-eslint/no-unused-vars | 'inverterBrands' is assigned a value but never used. Allowed unused vars must match /^_/u
frontend/src/pages/salesperson/SolarDesigner.tsx | 389:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'livePricing.cablesRatePerKw', 'livePricing.gstCablePct', 'livePricing.gstInstallPct', 'livePricing.gstInverterPct', 'livePricing.gstPanelPct', 'livePricing.gstStructurePct', 'livePricing.installRatePerKw', 'livePricing.inverterRatePerKw', 'livePricing.mountingRatePerKw', 'livePricing.panelRatePerW', 'selectedInverter.capacityKw', 'selectedPanel.wattage', and 'state'. Either include them or remove the dependency array
frontend/src/pages/salesperson/SolarDesigner.tsx | 412:6 | warning | react-hooks/exhaustive-deps | React Hook useCallback has a missing dependency: 'state.systemKw'. Either include it or remove the dependency array
frontend/src/pages/salesperson/SolarDesigner.tsx | 654:6 | warning | react-hooks/exhaustive-deps | React Hook useMemo has a missing dependency: 'state'. Either include it or remove the dependency array
frontend/src/pages/salesperson/VisitMap.tsx | 104:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a missing dependency: 'start'. Either include it or remove the dependency array. Outer scope values like 'window.google.maps' aren't valid dependencies because mutating them doesn't re-render the component
frontend/src/pages/salesperson/VisitMap.tsx | 168:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'onRouteReady', 'start', and 'visits'. Either include them or remove the dependency array. If 'onRouteReady' changes too often, find the parent component that defines it and wrap that definition in useCallback
frontend/src/pages/salesperson/VisitMap.tsx | 168:31 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a complex expression in the dependency array. Extract it to a separate variable so it can be statically checked
frontend/src/pages/salesperson/VisitMap.tsx | 203:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'currentLoc' and 'navTarget'. Either include them or remove the dependency array
frontend/src/pages/salesperson/VisitMap.tsx | 227:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a missing dependency: 'currentLoc'. Either include it or remove the dependency array
frontend/src/pages/salesperson/VisitMap.tsx | 306:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has missing dependencies: 'currentLoc', 'nearbyVisits', 'startLocation', and 'todayVisits'. Either include them or remove the dependency array
frontend/src/pages/solar-designer/StudioPage.tsx | 41:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a missing dependency: 'store'. Either include it or remove the dependency array
frontend/src/pages/solar-designer/StudioPage.tsx | 50:6 | warning | react-hooks/exhaustive-deps | React Hook useEffect has a missing dependency: 'store'. Either include it or remove the dependency array
frontend/src/utils/sld-calculator.ts | 100:9 | warning | @typescript-eslint/no-unused-vars | 'maxCurrentPerMppt' is assigned a value but never used. Allowed unused vars must match /^_/u
