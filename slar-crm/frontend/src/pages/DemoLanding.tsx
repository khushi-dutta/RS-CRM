import { useNavigate } from 'react-router-dom';
import { Home, Zap, Calculator, ArrowRight, Check } from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';

export default function DemoLanding() {
  const navigate = useNavigate();

  const capabilities = [
    'Draw roof polygons on satellite maps',
    'Mark obstructions (water tanks, AC units)',
    'Select from 15+ panel models',
    'Choose portrait or landscape orientation',
    'Auto-generate optimal panel layout',
    'View 3D roof with placed panels',
    'Simulate sun position & shadows',
    'Calculate system size & efficiency',
  ];

  return (
    <div className="min-h-screen bg-[#F5F5F7] dark:bg-[#0B0B0D] flex items-center justify-center p-6">
      <div className="max-w-4xl w-full space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-[12px] bg-[#0071E3] text-white flex items-center justify-center mx-auto mb-3 shadow-card">
            <Zap size={22} strokeWidth={1.75} />
          </div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
            Slar CRM — Solar Designer Demo
          </h1>
          <p className="text-[14px] text-[#6E6E73] m-0">
            Interactive 3D solar roof modeling, shading simulation, and yield calculation
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <div className="space-y-2">
              <div className="w-9 h-9 rounded-[8px] bg-[#EAF3FF] text-[#0071E3] flex items-center justify-center">
                <Home size={18} strokeWidth={1.5} />
              </div>
              <h3 className="text-[15px] font-semibold m-0">Roof Mapping</h3>
              <p className="text-[13px] text-[#6E6E73] m-0">
                Trace roof geometry on satellite imagery with precision polygon controls.
              </p>
            </div>
          </Card>

          <Card>
            <div className="space-y-2">
              <div className="w-9 h-9 rounded-[8px] bg-[#E8F8EE] text-[#157F3D] flex items-center justify-center">
                <Zap size={18} strokeWidth={1.5} />
              </div>
              <h3 className="text-[15px] font-semibold m-0">Auto Panel Layout</h3>
              <p className="text-[13px] text-[#6E6E73] m-0">
                Automated stringing and module placement with setback and keep-out zones.
              </p>
            </div>
          </Card>

          <Card>
            <div className="space-y-2">
              <div className="w-9 h-9 rounded-[8px] bg-[#FEF6E7] text-[#B45309] flex items-center justify-center">
                <Calculator size={18} strokeWidth={1.5} />
              </div>
              <h3 className="text-[15px] font-semibold m-0">3D Simulation</h3>
              <p className="text-[13px] text-[#6E6E73] m-0">
                Real-time sun-path simulation, shading loss estimation, and ROI metrics.
              </p>
            </div>
          </Card>
        </div>

        <Card>
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
                Ready to design a solar array?
              </h3>
              <p className="text-[13px] text-[#6E6E73] mt-0.5 mb-0">
                No sign-in required for the interactive studio preview.
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <Button variant="secondary" onClick={() => navigate('/login')}>
                Login to CRM
              </Button>
              <Button
                variant="primary"
                iconRight={<ArrowRight size={14} strokeWidth={1.75} />}
                onClick={() => navigate('/demo/solar-designer')}
              >
                Launch Solar Designer
              </Button>
            </div>
          </div>
        </Card>

        <Card title="Included Capabilities">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {capabilities.map((cap) => (
              <div key={cap} className="flex items-center gap-2 text-[13.5px] text-[#1D1D1F] dark:text-[#F5F5F7]">
                <span className="w-5 h-5 rounded-full bg-[#E8F8EE] text-[#157F3D] flex items-center justify-center shrink-0">
                  <Check size={12} strokeWidth={2.5} />
                </span>
                <span>{cap}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
