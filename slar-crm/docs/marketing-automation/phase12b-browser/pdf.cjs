const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');

assert.match(process.env.DATABASE_URL || '', /@127\.0\.0\.1:55439\/rs_crm_phase12b_dashboard_test$/);
assert.ok(process.env.PHASE6_FIXTURE_PASSWORD);
const port = process.env.BROWSER_API_PORT || '4005';
assert.match(port, /^\d{4,5}$/);
const base = 'http://127.0.0.1:' + port + '/api/';

async function login(role) {
  const reply = await fetch(base + 'auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: role + '@example.invalid', password: process.env.PHASE6_FIXTURE_PASSWORD }),
  });
  assert.equal(reply.status, 200);
  const body = await reply.json();
  assert.ok(body.accessToken);
  return { Authorization: 'Bearer ' + body.accessToken };
}

async function verify(path, headers, label) {
  const reply = await fetch(base + path, { headers });
  assert.equal(reply.status, 200);
  assert.match(reply.headers.get('content-type'), /application\/pdf/);
  const bytes = Buffer.from(await reply.arrayBuffer());
  assert.equal(bytes.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(bytes.length > 1000);
  console.log('PASS ' + label + ' PDF returned by the authenticated application');
}

async function runPdf() {
  const prisma = new PrismaClient();
  try {
    const [proposal, invoice] = await Promise.all([prisma.solarProposal.findFirstOrThrow(), prisma.invoice.findFirstOrThrow()]);
    const headers = await login('admin');
    await verify('proposals/' + proposal.id + '/pdf', headers, 'proposal');
    await verify('invoices/' + invoice.id + '/pdf', headers, 'invoice');
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) runPdf().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { runPdf };
