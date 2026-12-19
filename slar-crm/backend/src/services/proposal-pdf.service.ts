import PDFDocument from 'pdfkit';
import { Lead, SolarProposal } from '@prisma/client';
import { CompanyProfile } from './settings.service';

// The built-in PDF fonts have no rupee sign, so amounts are written with "Rs."
const rupees = (n: number) => `Rs. ${Math.round(n).toLocaleString('en-IN')}`;

type ProposalForPdf = SolarProposal & { lead: Pick<Lead, 'name' | 'phone' | 'address' | 'city'> };

/** A one-page summary of a saved proposal. Details that were never entered are left out. */
export function generateProposalPDF(proposal: ProposalForPdf, company: CompanyProfile, address: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const p = proposal;
    const doc = new PDFDocument({ size: 'A4', margin: 42, info: { Title: `Solar Proposal v${p.versionNumber} - ${p.lead.name}` } });
    const buffers: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => buffers.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);

    const PX = 42;
    const W = doc.page.width - PX * 2;

    doc.rect(0, 0, doc.page.width, 84).fill('#0f172a');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(18).text(company.name || 'Solar Proposal', PX, 20, { width: W, height: 22, ellipsis: true });
    doc.font('Helvetica').fontSize(9).fillColor('#cbd5e1')
      .text([company.phone, company.email].filter(Boolean).join('  |  '), PX, 46, { width: W });
    const date = p.createdAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
    doc.text(`Proposal v${p.versionNumber}  |  ${date}`, PX, 60, { width: W });

    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(16)
      .text(`${p.systemSizeKw} kW Rooftop Solar System`, PX, 104, { width: W });
    doc.moveDown(0.4).font('Helvetica').fontSize(10).fillColor('#475569')
      .text([`Prepared for ${p.lead.name}`, p.lead.phone, address].filter(Boolean).join('\n'), { width: W });

    const section = (title: string, rows: [string, string | null][]) => {
      doc.moveDown(1.2).font('Helvetica-Bold').fontSize(11).fillColor('#1d4ed8').text(title, PX, doc.y, { width: W });
      doc.moveDown(0.3);
      for (const [label, value] of rows) {
        if (!value) continue;
        const y = doc.y + 5;
        const isTotal = label.startsWith('Net cost');
        doc.font(isTotal ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor('#475569').text(label, PX, y, { width: 180 });
        doc.font('Helvetica-Bold').fillColor('#0f172a').text(value, PX + 190, y, { width: W - 190, align: 'right' });
        doc.y += 5;
        doc.moveTo(PX, doc.y).lineTo(PX + W, doc.y).lineWidth(0.5).strokeColor('#e2e8f0').stroke();
      }
    };

    const product = (brand: string, model: string) => [brand, model].filter(Boolean).join(' ') || null;
    section('System', [
      ['Solar panels', product(p.panelBrand, p.panelModel)],
      ['Number of panels', `${p.panelCount} x ${p.panelWattage} W`],
      ['DCR panels', p.isDCR ? 'Yes' : 'No'],
      ['Inverter', product(p.inverterBrand, p.inverterModel)],
      ['Inverter capacity', p.inverterCapacity ? `${p.inverterCapacity} kW` : null],
      ['Expected generation', p.annualGeneration ? `${Math.round(p.annualGeneration).toLocaleString('en-IN')} kWh per year` : null],
    ]);
    section('Cost', [
      ['Total system cost', rupees(p.totalCost)],
      ['Subsidy', p.subsidyAmount ? `- ${rupees(p.subsidyAmount)}` : null],
      ['Net cost after subsidy', rupees(p.netCost)],
    ]);
    if (p.loanApplicable) {
      section('Loan', [
        ['Loan amount', p.loanAmount ? rupees(p.loanAmount) : null],
        ['Tenure', p.loanTenure ? `${p.loanTenure} months` : null],
        ['Monthly instalment (EMI)', p.emi ? rupees(p.emi) : null],
      ]);
    }

    doc.end();
  });
}
