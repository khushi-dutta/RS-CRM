import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { useDesignStore, MODULE_DATABASE, INVERTER_DATABASE, matchesProjectType } from './store/designStore';
import { Settings } from 'lucide-react';

type ProjectType = 'residential' | 'commercial' | 'utility';

export default function ProjectSetupWizard() {
  const store = useDesignStore();
  const [projectType, setProjectType] = useState<ProjectType | null>(null);

  const navigate = useNavigate();
  const signedIn = useAuthStore((s) => !!s.accessToken);
  const [saved, setSaved] = useState<{ id: string; name: string; updatedAt: string }[]>([]);

  // A lead opens its own design by itself; only a design without a lead has to be picked from a list
  useEffect(() => {
    if (!signedIn || store.leadId) return;
    api.get('/solar-projects').then(({ data }) => setSaved(data.data)).catch(() => setSaved([]));
  }, [signedIn, store.leadId]);

  const handleFinish = () => {
    if (!projectType) return;
    // Module & inverter are now chosen later (at Fill Face / when attaching an
    // inverter). We still seed category-appropriate defaults so those flows have
    // a sensible starting selection.
    const defaultModule = MODULE_DATABASE.find(m => matchesProjectType(m, projectType) && m.brand !== 'Generic') ||
                          MODULE_DATABASE.find(m => matchesProjectType(m, projectType)) ||
                          MODULE_DATABASE[0];
    const defaultInverter = INVERTER_DATABASE.find(i => matchesProjectType(i, projectType) && i.brand !== 'Generic') ||
                            INVERTER_DATABASE.find(i => matchesProjectType(i, projectType)) ||
                            INVERTER_DATABASE[0];
    store.setProjectConfig({
      type: projectType,
      defaultModuleId: defaultModule.id,
      defaultInverterId: defaultInverter.id,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm p-4">
      <div className="bg-neutral-900 border border-neutral-800 rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">

        {/* Header */}
        <div className="flex items-center px-6 py-4 border-b border-neutral-800 bg-neutral-900/50">
          <div className="p-2 bg-neutral-900/20 text-neutral-300 rounded-lg mr-4">
            <Settings className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-white">Project Setup</h2>
            <p className="text-sm text-neutral-400">Choose your project type to get started</p>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          <h3 className="text-lg font-medium text-white mb-4">Select Project Type</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              { id: 'residential', title: 'Residential', desc: '1 - 20 kW systems' },
              { id: 'commercial', title: 'Commercial', desc: '20 kW - 5 MW systems' },
              { id: 'utility', title: 'Utility Scale', desc: 'Large ground-mount systems' },
            ].map(pt => (
              <button
                key={pt.id}
                onClick={() => setProjectType(pt.id as ProjectType)}
                className={`p-4 rounded-xl border text-left transition-all ${
                  projectType === pt.id
                    ? 'bg-neutral-900/20 border-neutral-700 ring-1 ring-slate-600'
                    : 'bg-neutral-800/30 border-neutral-700 hover:border-slate-500 hover:bg-neutral-800/50'
                }`}
              >
                <div className="font-semibold text-white mb-1 capitalize">{pt.title}</div>
                <div className="text-xs text-neutral-400">{pt.desc}</div>
              </button>
            ))}
          </div>
          <p className="text-xs text-neutral-500 mt-6">
            You'll choose the solar module when filling a roof face, and the inverter model after placing
            an inverter. Available equipment is filtered to match your project type.
          </p>
          {saved.length > 0 && !store.projectId && (
            <div className="mt-6">
              <h3 className="text-sm font-medium text-white mb-2">Or open a saved design</h3>
              <div className="max-h-40 overflow-y-auto space-y-1">
                {saved.map((design) => (
                  <button
                    key={design.id}
                    onClick={() => navigate(`/studio/${design.id}`)}
                    className="w-full flex justify-between px-3 py-2 rounded-lg border border-neutral-700 bg-neutral-800/30 hover:bg-neutral-800 text-left text-sm text-white"
                  >
                    <span className="truncate">{design.name}</span>
                    <span className="text-neutral-400 shrink-0 ml-3">{dayjs(design.updatedAt).format('D MMM YYYY')}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-6 border-t border-neutral-800 bg-neutral-900/50 flex justify-end">
          <button
            onClick={handleFinish}
            disabled={!projectType}
            className="flex items-center px-6 py-2 bg-neutral-900 hover:bg-neutral-800 text-white font-medium rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            Start Designing
          </button>
        </div>

      </div>
    </div>
  );
}
