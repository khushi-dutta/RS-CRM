import { Check } from 'lucide-react';
import { useStudioStore } from '../hooks/useStudioStore';
import type { ToolType } from '../store/types';

interface DesignGuideProps {
  onOpenLocation: () => void;
  onOpenAutoString: () => void;
  onOpenMoney: () => void;
}

interface Step {
  title: string;
  help: string;
  done: boolean;
  /** Why it cannot be done yet. */
  waitingFor?: string;
  actions: { label: string; run: () => void; busy?: boolean }[];
}

/** The way from an empty map to a priced design. The next step is open, and its button starts it. */
export default function DesignGuide({ onOpenLocation, onOpenAutoString, onOpenMoney }: DesignGuideProps) {
  const store = useStudioStore();
  const { roofs, subArrays, inverters } = store;
  const hasPanels = subArrays.some(sa => sa.modules.length > 0);
  const emptyRoof = roofs.find(r => !subArrays.some(sa => sa.roofId === r.id && sa.modules.length > 0)) ?? roofs[0];

  const isShadingDone = store.solarAccessRun && !store.solarAccessStale && Object.keys(store.solarAccess).length > 0;
  const isChecking = store.solarAnalysisComputing && !isShadingDone;

  const draw = (tool: ToolType) => {
    store.setViewMode('2d');
    store.setActiveTool(tool);
    store.setMobileDrawer(null);
  };

  const steps: Step[] = [
    {
      title: 'Choose the site', help: 'Find the building on the map. This also brings in its sun and weather.',
      done: !!store.locationData,
      actions: [{ label: 'Choose location', run: onOpenLocation }],
    },
    {
      title: 'Draw the roof', help: 'Click each corner of the roof on the map, then press Enter.',
      done: roofs.length > 0,
      actions: [
        { label: 'Flat roof', run: () => draw('model_flat') },
        { label: 'Sloped roof', run: () => draw('model_pitch') },
        { label: 'Ground', run: () => draw('model_ground') },
      ],
    },
    {
      title: 'Fill it with panels', help: 'Opens the roof. There, press Fill with panels.',
      done: hasPanels, waitingFor: roofs.length === 0 ? 'Draw a roof first' : undefined,
      actions: [{ label: 'Open the roof', run: () => store.selectObjects([emptyRoof.id], 'roof') }],
    },
    {
      title: 'Add inverters and wiring', help: 'Picks the inverters and joins the panels into strings.',
      done: inverters.some(inv => inv.strings.some(s => s.moduleIds.length > 0)),
      waitingFor: hasPanels ? undefined : 'Add panels first',
      actions: [{ label: 'Wire automatically', run: onOpenAutoString }],
    },
    {
      title: 'Check the shading', help: 'Works out how much sun each panel gets through the year.',
      done: isShadingDone,
      waitingFor: hasPanels ? undefined : 'Add panels first',
      actions: [{
        label: isChecking ? 'Checking…' : 'Check shading',
        busy: isChecking,
        run: () => { store.setSolarAccessRun(true); void store.runSolarAnalysis(); },
      }],
    },
    {
      title: 'Work out the savings', help: 'Enter how much electricity the customer uses in a year.',
      done: !!store.annualConsumptionKwh, waitingFor: hasPanels ? undefined : 'Add panels first',
      actions: [{ label: 'Open savings', run: onOpenMoney }],
    },
  ];
  const next = steps.findIndex(s => !s.done);

  return (
    <div className="panel-section">
      <div className="panel-section-title">{next === -1 ? 'All steps done' : `Step ${next + 1} of ${steps.length}`}</div>
      <ol className="design-guide">
        {steps.map((step, i) => (
          <li key={step.title} className={step.done ? 'done' : i === next ? 'next' : ''}>
            <span className="design-guide-mark">{step.done ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="design-guide-title">
                {step.title}
                {step.done && !step.waitingFor && (
                  <button className="design-guide-again" onClick={step.actions[0].run} disabled={step.actions[0].busy}
                    aria-label={`${step.title}: open again`}>Open</button>
                )}
              </div>
              {i === next && (
                <>
                  <p>{step.help}</p>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {step.actions.map((action, a) => (
                      <button key={action.label} className={`panel-btn ${a === 0 ? 'panel-btn-primary' : ''}`}
                        style={{ width: 'auto', padding: '8px 12px' }} disabled={action.busy} onClick={action.run}>
                        {action.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {!step.done && i !== next && step.waitingFor && <small>{step.waitingFor}</small>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
