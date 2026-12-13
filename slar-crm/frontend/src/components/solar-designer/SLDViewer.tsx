/**
 * SLD Viewer Modal - Display and export Single Line Diagram
 */

import React, { useRef } from 'react';
import { Modal, Button, Tabs, Table, Space, message, Descriptions } from 'antd';
import { DownloadOutlined, FileTextOutlined, PrinterOutlined, ZoomInOutlined, ZoomOutOutlined } from '@ant-design/icons';
import { SLDConfiguration } from '../../utils/sld-calculator';
import SLDDiagram from './SLDDiagram';

interface SLDViewerProps {
  visible: boolean;
  onClose: () => void;
  config: SLDConfiguration;
  projectName?: string;
}

export const SLDViewer: React.FC<SLDViewerProps> = ({ 
  visible, 
  onClose, 
  config,
  projectName = 'Solar Project'
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = React.useState(100);

  const handleDownloadSVG = () => {
    const svgElement = document.querySelector('#sld-diagram-container svg');
    if (!svgElement) return;

    const svgData = new XMLSerializer().serializeToString(svgElement);
    const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    
    const link = document.createElement('a');
    link.href = url;
    link.download = `SLD-${projectName.replace(/\s+/g, '-')}-${new Date().toISOString().split('T')[0]}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    message.success('SLD downloaded as SVG');
  };

  const handleDownloadPNG = () => {
    const svgElement = document.querySelector('#sld-diagram-container svg');
    if (!svgElement) return;

    const svgData = new XMLSerializer().serializeToString(svgElement);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      canvas.width = 1200 * 2; // 2x for better quality
      canvas.height = 1400 * 2;
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      
      canvas.toBlob((blob) => {
        if (blob) {
          const pngUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = pngUrl;
          link.download = `SLD-${projectName.replace(/\s+/g, '-')}-${new Date().toISOString().split('T')[0]}.png`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(pngUrl);
          message.success('SLD downloaded as PNG');
        }
      });
      
      URL.revokeObjectURL(url);
    };

    img.src = url;
  };

  const handlePrint = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const svgElement = document.querySelector('#sld-diagram-container svg');
    if (!svgElement) return;

    const svgData = new XMLSerializer().serializeToString(svgElement);
    
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Single Line Diagram - ${projectName}</title>
          <style>
            body { margin: 0; padding: 20px; }
            @media print {
              body { margin: 0; }
              svg { width: 100%; height: auto; }
            }
          </style>
        </head>
        <body>
          ${svgData}
          <script>
            window.onload = () => {
              window.print();
              // window.close(); // Uncomment to auto-close after print
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const stringConfigColumns = [
    { title: 'Parameter', dataIndex: 'param', key: 'param' },
    { title: 'Value', dataIndex: 'value', key: 'value' },
  ];

  const stringConfigData = [
    { key: '1', param: 'Panels per String', value: config.stringConfig.panelsPerString },
    { key: '2', param: 'Strings in Parallel', value: config.stringConfig.stringsInParallel },
    { key: '3', param: 'Total Panels', value: config.stringConfig.totalPanels },
    { key: '4', param: 'String Voc', value: `${config.stringConfig.stringVoc} V` },
    { key: '5', param: 'String Vmpp', value: `${config.stringConfig.stringVmpp} V` },
    { key: '6', param: 'String Isc', value: `${config.stringConfig.stringIsc} A` },
    { key: '7', param: 'String Impp', value: `${config.stringConfig.stringImpp} A` },
  ];

  const mpptColumns = [
    { title: 'MPPT', dataIndex: 'mpptNumber', key: 'mpptNumber' },
    { title: 'Strings', dataIndex: 'stringsConnected', key: 'stringsConnected' },
    { title: 'Total Current (A)', dataIndex: 'totalCurrent', key: 'totalCurrent' },
  ];

  const cableColumns = [
    { title: 'Location', dataIndex: 'location', key: 'location' },
    { title: 'Size', dataIndex: 'cableSize', key: 'cableSize' },
    { title: 'Current (A)', dataIndex: 'currentRating', key: 'currentRating' },
    { title: 'Type', dataIndex: 'type', key: 'type' },
    { title: 'Max V-Drop (%)', dataIndex: 'voltageDrop', key: 'voltageDrop' },
  ];

  const protectionColumns = [
    { title: 'Type', dataIndex: 'type', key: 'type' },
    { title: 'Location', dataIndex: 'location', key: 'location' },
    { title: 'Rating', dataIndex: 'rating', key: 'rating' },
    { title: 'Standard', dataIndex: 'standard', key: 'standard' },
    { title: 'Qty', dataIndex: 'quantity', key: 'quantity', width: 60 },
  ];

  const tabItems = [
    {
      key: '1',
      label: 'SLD Diagram',
      icon: <FileTextOutlined />,
      children: (
        <div>
          <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Space>
              <Button 
                icon={<ZoomOutOutlined />} 
                onClick={() => setZoom(Math.max(50, zoom - 10))}
                disabled={zoom <= 50}
              >
                Zoom Out
              </Button>
              <span style={{ minWidth: 60, textAlign: 'center' }}>{zoom}%</span>
              <Button 
                icon={<ZoomInOutlined />} 
                onClick={() => setZoom(Math.min(150, zoom + 10))}
                disabled={zoom >= 150}
              >
                Zoom In
              </Button>
            </Space>
            <Space>
              <Button icon={<PrinterOutlined />} onClick={handlePrint}>
                Print
              </Button>
              <Button icon={<DownloadOutlined />} onClick={handleDownloadSVG}>
                Download SVG
              </Button>
              <Button type="primary" icon={<DownloadOutlined />} onClick={handleDownloadPNG}>
                Download PNG
              </Button>
            </Space>
          </div>
          <div 
            id="sld-diagram-container"
            style={{ 
              overflow: 'auto', 
              maxHeight: '70vh', 
              border: '1px solid #e5e7eb',
              borderRadius: '8px',
              backgroundColor: '#f9fafb',
              padding: '20px'
            }}
          >
            <div style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'top left' }}>
              <SLDDiagram config={config} showTitle={true} />
            </div>
          </div>
        </div>
      ),
    },
    {
      key: '2',
      label: 'String Configuration',
      children: (
        <div style={{ maxHeight: '70vh', overflow: 'auto' }}>
          <Descriptions title="System Overview" bordered column={2} size="small">
            <Descriptions.Item label="System Capacity">{config.systemKw.toFixed(1)} kWp</Descriptions.Item>
            <Descriptions.Item label="Total Panels">{config.panelCount} pcs</Descriptions.Item>
            <Descriptions.Item label="Panel Wattage">{config.panel.wattage} W</Descriptions.Item>
            <Descriptions.Item label="Inverter Capacity">{config.inverter.capacityKw} kW</Descriptions.Item>
            <Descriptions.Item label="DC:AC Ratio">
              {(config.systemKw / config.inverter.capacityKw).toFixed(2)}:1
            </Descriptions.Item>
            <Descriptions.Item label="Phase">{config.inverter.phase}</Descriptions.Item>
          </Descriptions>

          <h3 style={{ marginTop: 24, marginBottom: 16 }}>String Configuration</h3>
          <Table 
            columns={stringConfigColumns} 
            dataSource={stringConfigData} 
            pagination={false}
            size="small"
            bordered
          />

          <h3 style={{ marginTop: 24, marginBottom: 16 }}>MPPT Assignments</h3>
          <Table 
            columns={mpptColumns} 
            dataSource={config.stringConfig.mpptAssignments.map((m, i) => ({ ...m, key: i }))} 
            pagination={false}
            size="small"
            bordered
          />
        </div>
      ),
    },
    {
      key: '3',
      label: 'Cables & Protection',
      children: (
        <div style={{ maxHeight: '70vh', overflow: 'auto' }}>
          <h3 style={{ marginBottom: 16 }}>DC Cables</h3>
          <Table 
            columns={cableColumns} 
            dataSource={config.dcCables.map((c, i) => ({ ...c, key: i }))} 
            pagination={false}
            size="small"
            bordered
          />

          <h3 style={{ marginTop: 24, marginBottom: 16 }}>AC Cables</h3>
          <Table 
            columns={cableColumns} 
            dataSource={config.acCables.map((c, i) => ({ ...c, key: i }))} 
            pagination={false}
            size="small"
            bordered
          />

          <h3 style={{ marginTop: 24, marginBottom: 16 }}>Protection Devices</h3>
          <Table 
            columns={protectionColumns} 
            dataSource={config.protectionDevices.map((p, i) => ({ ...p, key: i }))} 
            pagination={false}
            size="small"
            bordered
          />

          <h3 style={{ marginTop: 24, marginBottom: 16 }}>Earthing System</h3>
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="Earth Pits">{config.earthingSystem.earthPitCount} nos</Descriptions.Item>
            <Descriptions.Item label="Earth Resistance">{config.earthingSystem.earthingResistance}</Descriptions.Item>
            <Descriptions.Item label="Earthing Conductor">{config.earthingSystem.earthingConductor}</Descriptions.Item>
            <Descriptions.Item label="Lightning Protection">
              {config.earthingSystem.lightningProtection ? 'Required' : 'Recommended'}
            </Descriptions.Item>
          </Descriptions>
        </div>
      ),
    },
    {
      key: '4',
      label: 'Technical Notes',
      children: (
        <div style={{ maxHeight: '70vh', overflow: 'auto', padding: '0 8px' }}>
          <ul style={{ lineHeight: 2 }}>
            {config.technicalNotes.map((note, idx) => (
              <li key={idx} style={{ marginBottom: 8 }}>
                <span style={{ fontWeight: 500 }}>{note}</span>
              </li>
            ))}
          </ul>
          
          <div style={{ 
            marginTop: 32, 
            padding: 16, 
            backgroundColor: '#fef3c7', 
            borderLeft: '4px solid #f59e0b',
            borderRadius: 4 
          }}>
            <h4 style={{ marginTop: 0, color: '#92400e' }}>Important Compliance Requirements:</h4>
            <ul style={{ marginBottom: 0, color: '#78350f' }}>
              <li>All electrical work must be carried out by licensed electricians</li>
              <li>Mandatory inspection by CEA/State Electricity Board before commissioning</li>
              <li>System must comply with CEA (Technical Standards) Regulations 2013</li>
              <li>Net metering agreement required with DISCOM</li>
              <li>Insurance and maintenance contract recommended</li>
              <li>Regular inspection of earthing system (at least annually)</li>
            </ul>
          </div>
        </div>
      ),
    },
  ];

  return (
    <Modal
      title={
        <div>
          <FileTextOutlined style={{ marginRight: 8, color: '#1e40af' }} />
          <span style={{ fontSize: 18, fontWeight: 600 }}>Single Line Diagram (SLD)</span>
          <div style={{ fontSize: 12, fontWeight: 400, color: '#666', marginTop: 4 }}>
            {config.systemKw.toFixed(1)} kWp Solar PV System • {projectName}
          </div>
        </div>
      }
      open={visible}
      onCancel={onClose}
      width="95vw"
      style={{ top: 20 }}
      footer={[
        <Button key="close" onClick={onClose}>
          Close
        </Button>,
      ]}
    >
      <Tabs items={tabItems} />
    </Modal>
  );
};

export default SLDViewer;
