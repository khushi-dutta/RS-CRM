import React, { useState, useMemo } from 'react';
import { useDesignStore, MODULE_DATABASE, INVERTER_DATABASE } from './store/designStore';
import { Settings, Check, ChevronRight } from 'lucide-react';

export default function ProjectSetupWizard() {
  const store = useDesignStore();
  const [projectType, setProjectType] = useState<'residential' | 'commercial' | 'utility' | null>(null);
  const [selectedModule, setSelectedModule] = useState<string | null>(null);
  const [selectedInverter, setSelectedInverter] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const availableModules = useMemo(() => {
    if (!projectType) return [];
    return MODULE_DATABASE.filter(m => m.category === projectType);
  }, [projectType]);

  const availableInverters = useMemo(() => {
    if (!projectType) return [];
    return INVERTER_DATABASE.filter(i => i.category === projectType);
  }, [projectType]);

  const handleNext = () => {
    if (step === 1 && projectType) {
      setStep(2);
      // Auto-select first available if not selected
      if (!selectedModule && availableModules.length > 0) setSelectedModule(availableModules[0].id);
    } else if (step === 2 && selectedModule) {
      setStep(3);
      if (!selectedInverter && availableInverters.length > 0) setSelectedInverter(availableInverters[0].id);
    } else if (step === 3 && selectedInverter) {
      store.setProjectConfig({
        type: projectType!,
        defaultModuleId: selectedModule!,
        defaultInverterId: selectedInverter!
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/90 backdrop-blur-sm p-4">
      <div className="bg-slate-800 border border-slate-700 rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="flex items-center px-6 py-4 border-b border-slate-700 bg-slate-800/50">
          <div className="p-2 bg-blue-500/20 text-blue-400 rounded-lg mr-4">
            <Settings className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-white">Project Setup</h2>
            <p className="text-sm text-slate-400">Configure default hardware for this project</p>
          </div>
        </div>

        {/* Stepper */}
        <div className="flex px-6 py-3 border-b border-slate-700 bg-slate-900/50">
          {[
            { num: 1, label: 'Project Type' },
            { num: 2, label: 'Solar Panel' },
            { num: 3, label: 'Inverter' }
          ].map((s, i) => (
            <React.Fragment key={s.num}>
              <div className={`flex items-center ${step >= s.num ? 'text-blue-400' : 'text-slate-500'}`}>
                <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold mr-2 ${step >= s.num ? 'bg-blue-500 text-white' : 'bg-slate-700 text-slate-400'}`}>
                  {step > s.num ? <Check className="w-3 h-3" /> : s.num}
                </div>
                <span className="text-sm font-medium">{s.label}</span>
              </div>
              {i < 2 && <div className="flex-1 mx-4 h-px bg-slate-700 my-auto" />}
            </React.Fragment>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {step === 1 && (
            <div className="space-y-4">
              <h3 className="text-lg font-medium text-white mb-4">Select Project Type</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  { id: 'residential', title: 'Residential', desc: '1 - 20 kW systems' },
                  { id: 'commercial', title: 'Commercial', desc: '20 kW - 5 MW systems' },
                  { id: 'utility', title: 'Utility Scale', desc: 'Large ground-mount systems' }
                ].map(pt => (
                  <button
                    key={pt.id}
                    onClick={() => setProjectType(pt.id as any)}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      projectType === pt.id 
                        ? 'bg-blue-500/20 border-blue-500 ring-1 ring-blue-500' 
                        : 'bg-slate-700/30 border-slate-600 hover:border-slate-500 hover:bg-slate-700/50'
                    }`}
                  >
                    <div className="font-semibold text-white mb-1 capitalize">{pt.title}</div>
                    <div className="text-xs text-slate-400">{pt.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h3 className="text-lg font-medium text-white mb-4">Select Default Solar Panel</h3>
              <div className="grid grid-cols-1 gap-2">
                {availableModules.map(m => (
                  <button
                    key={m.id}
                    onClick={() => setSelectedModule(m.id)}
                    className={`flex items-center justify-between p-3 rounded-lg border transition-all ${
                      selectedModule === m.id 
                        ? 'bg-blue-500/20 border-blue-500' 
                        : 'bg-slate-700/30 border-slate-600 hover:bg-slate-700/50'
                    }`}
                  >
                    <div className="text-left">
                      <div className="font-medium text-white">{m.model}</div>
                      <div className="text-xs text-slate-400">{m.brand} • {m.wattage}W • {(m.efficiency * 100).toFixed(1)}% Efficiency</div>
                    </div>
                    {selectedModule === m.id && <Check className="w-5 h-5 text-blue-400" />}
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h3 className="text-lg font-medium text-white mb-4">Select Default Inverter</h3>
              <div className="grid grid-cols-1 gap-2">
                {availableInverters.map(inv => (
                  <button
                    key={inv.id}
                    onClick={() => setSelectedInverter(inv.id)}
                    className={`flex items-center justify-between p-3 rounded-lg border transition-all ${
                      selectedInverter === inv.id 
                        ? 'bg-blue-500/20 border-blue-500' 
                        : 'bg-slate-700/30 border-slate-600 hover:bg-slate-700/50'
                    }`}
                  >
                    <div className="text-left">
                      <div className="font-medium text-white">{inv.model}</div>
                      <div className="text-xs text-slate-400">{inv.brand} • {inv.capacityKw}kW • {inv.phase} Phase</div>
                    </div>
                    {selectedInverter === inv.id && <Check className="w-5 h-5 text-blue-400" />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-6 border-t border-slate-700 bg-slate-800/50 flex justify-end">
          {step > 1 && (
            <button
              onClick={() => setStep(step - 1 as any)}
              className="px-4 py-2 text-slate-300 hover:text-white mr-4"
            >
              Back
            </button>
          )}
          <button
            onClick={handleNext}
            disabled={(step === 1 && !projectType) || (step === 2 && !selectedModule) || (step === 3 && !selectedInverter)}
            className="flex items-center px-6 py-2 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {step === 3 ? 'Finish Setup' : 'Continue'}
            {step < 3 && <ChevronRight className="w-4 h-4 ml-2" />}
          </button>
        </div>

      </div>
    </div>
  );
}
