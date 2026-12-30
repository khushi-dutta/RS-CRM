const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');

const db = new PrismaClient();
const roles = [
  'ADMIN', 'CALLING_STAFF', 'SALESPERSON', 'PROJECT_HEAD', 'DOCUMENTATION',
  'WAREHOUSE', 'INSTALLATION', 'ACCOUNTANT', 'DEALER_ADMIN', 'DEALER_STAFF',
];
const zone = '3373a346-c75a-46ce-ae69-63f97f519ea9';
const synthetic = /^Phase (?:11|12) synthetic /;
const accounts = [...roles.map(role => role.toLowerCase()), 'reviewer'];

async function provision() {
  const password = await bcrypt.hash(process.env.PHASE6_FIXTURE_PASSWORD, 10);
  const dealer = process.env.MARKETING_DEALER_IDS;
  assert.match(dealer, /^[a-f0-9-]{36}$/);
  await db.zone.upsert({ where: { id: zone }, update: {}, create: {
    id: zone, name: 'Phase 12 synthetic zone', city: 'New Delhi', coordinates: [],
  } });
  const ownedDealer = await db.dealer.findUniqueOrThrow({ where: { id: dealer } });
  assert.match(ownedDealer.companyName, synthetic);
  for (const role of roles) {
    const name = role.toLowerCase();
    const email = name + '@example.invalid';
    const dealerId = role.startsWith('DEALER_') ? dealer : null;
    const user = await db.user.findUnique({ where: { email } });
    if (user) {
      assert.match(user.name, synthetic);
      assert.equal(user.role, role);
      assert.equal(user.dealerId, dealerId);
      const data = process.argv[2] === 'refresh' ? { zoneId: zone, password } : { zoneId: zone };
      await db.user.update({ where: { id: user.id }, data });
    } else {
      await db.user.create({ data: { email, name: 'Phase 12 synthetic ' + name, password, role, dealerId, zoneId: zone } });
    }
  }
  const dealerAdmin = await db.user.findUniqueOrThrow({ where: { email: 'dealer_admin@example.invalid' } });
  await db.dealer.update({ where: { id: dealer }, data: { adminUserId: dealerAdmin.id } });
  const key = 'COMPANY_PROFILE';
  const previous = await db.systemSetting.findUnique({ where: { key } });
  const profile = {
    address: 'Synthetic test address', gstin: '00AAAAA0000A0Z0', pan: 'AAAAA0000A',
    bankName: 'Fixture bank', accountNo: '000000000000', ifsc: 'TEST0000000', upiId: 'fixture@invalid',
    email: 'company@example.invalid', ...JSON.parse(previous?.value || '{}'),
  };
  await db.systemSetting.upsert({ where: { key }, create: { key, value: JSON.stringify(profile) }, update: { value: JSON.stringify(profile) } });
}

async function retire() {
  const password = await bcrypt.hash(randomUUID(), 10);
  await db.user.updateMany({
    where: { email: { in: accounts.map(name => name + '@example.invalid') },
      OR: [{ name: { startsWith: 'Phase 11 synthetic ' } }, { name: { startsWith: 'Phase 12 synthetic ' } }] },
    data: { password },
  });
}

assert.match(process.env.DATABASE_URL || '', /@127\.0\.0\.1:55439\/rs_crm_phase12b?_dashboard_test$/);
assert.ok(process.env.PHASE6_FIXTURE_PASSWORD);
(process.argv[2] === 'retire' ? retire() : provision())
  .then(() => console.log('Phase 12 synthetic roles ready'))
  .catch(error => { console.error(error.code || error.message); process.exitCode = 1; })
  .finally(() => db.$disconnect());
