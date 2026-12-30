const { launch, check, results, external, EN, HI, sleep } = require('../phase6b-browser/lib.cjs');
const { prisma: db } = require('../../../backend/dist/lib/clients');
const base = '/admin/marketing';
const studio = EN.studio, reports = EN.reporting;
const tag = process.env.P11_BROWSER_TAG, mode = process.argv[2] || 'workflow';
const apiPort = process.env.BROWSER_API_PORT || '4003';
const j = JSON.stringify;

const rootHas = (p, value) => p.until('__n(__root().innerText||document.body.innerText).includes(' + j(value) + ')', 'visible ' + value).then(() => true);
const link = (p, label, value) => p.fill(label, value);
const pick = async (p, label, start) => {
  const selector = '__field(' + j(label) + ')';
  const value = await p.until('[...(' + selector + '?.options??[])].find(o=>o.text.startsWith(' + j(start) + '))?.value', 'option ' + start);
  await p.fill(label, value);
  return value;
};
const inBrowser = (p, path) => p.ev("(async()=>{const token=JSON.parse(localStorage.getItem('slarcrm-auth')).state.accessToken;const res=await fetch('http://127.0.0.1:" + apiPort + "/api/" +
  path + "',{headers:{Authorization:'Bearer '+token}});return {status:res.status,body:await res.json()}})()");

async function workflow(p, b) {
  await p.login('admin');
  await p.go(base + '/content-studio');
  await p.has(studio.editor);
  check('Company brand is visible without an external logo URL', await p.has('Phase 11 Solar') && await p.ev("!!document.querySelector('img[alt=\"Company logo\"][src^=\"data:image/png\"]')"));
  const exact = await pick(p, studio.event, 'Phase 11 festival ' + tag);
  await pick(p, studio.promotion, 'Approved offer ' + tag);
  await p.fill(studio.name, 'Phase 11 email ' + tag);
  await p.fill(studio.subject, 'Manual solar update');
  await p.fill(studio.body, '<p>Learn more about our approved offer {{discount}}</p>');
  await p.fill(studio.plain, 'Learn more about our approved offer {{discount}}');
  await p.click(studio.preview);
  await rootHas(p, 'Manual solar update');
  check('Email preview uses a sandbox and the approved offer', await p.ev("document.querySelector('iframe')?.getAttribute('sandbox')===''") && await p.has('5%'));
  await p.click(studio.generate);
  check('Mock generation offers multiple labeled drafts', await p.has(studio.variation.replace('{{number}}', '2')) && await p.has('Mock AI is ready'));
  await p.click(studio.useVariation);
  await p.fill(studio.subject, 'Reviewed draft');
  await p.click(studio.saveTemplate);
  check('Existing template system saves a reusable template', await p.has(studio.savedTemplate));
  await pick(p, studio.template, 'Phase 11 email ' + tag);
  await p.click(studio.saveDraft);
  await p.has(studio.savedDraft);
  const draft = await db.marketingCampaign.findFirstOrThrow({ where: { scopeId: 'company', name: 'Phase 11 email ' + tag }, include: { contentRecords: true } });
  check('Draft persists the exact festival date and edited subject', draft.eventOccurrenceOn?.toISOString().slice(0, 10) === exact.split('|')[1] &&
    draft.contentRecords[0].subject === 'Reviewed draft' && draft.status === 'DRAFT');
  await p.click(studio.openComposer);
  await p.until("location.pathname.endsWith('/emails')", 'existing email composer route');
  check('Email composer opens the saved Studio draft', await rootHas(p, draft.name));

  await p.go(base + '/content-studio');
  await link(p, studio.channel, 'FACEBOOK');
  await p.fill(studio.name, 'Phase 11 manual Facebook ' + tag);
  await p.fill(studio.caption, 'Explore a solar consultation');
  await pick(p, studio.account, 'Synthetic Solar Page');
  await p.click(studio.saveDraft);
  await p.has(studio.savedDraft);
  await p.click(studio.submit);
  check('Manual Facebook content uses the existing approval workflow', await p.has(studio.submitted));

  const reviewer = await b.page('reviewer');
  await reviewer.login('reviewer');
  const inbox = await inBrowser(reviewer, 'notifications?pageSize=30');
  check('The independent reviewer receives an in-app approval request', inbox.status === 200 && JSON.stringify(inbox.body).includes('Marketing content review'));

  await p.go(base + '/content-studio');
  await link(p, studio.channel, 'INSTAGRAM');
  await p.fill(studio.name, 'Phase 11 manual Instagram ' + tag);
  await p.fill(studio.caption, 'Ask about solar for your home');
  await pick(p, studio.media, 'Studio fixture.png');
  await p.click(studio.preview);
  await rootHas(p, 'Ask about solar for your home');
  check('Instagram preview uses the authorized reusable image', await p.until("[...document.images].some(i=>i.alt==='Synthetic image'&&i.complete&&i.naturalWidth>0)", 'authorized media'));
  await p.click(studio.saveDraft);
  check('Manual Instagram content is saved as a draft', await p.has(studio.savedDraft));
}

async function analytics(p, b) {
  await p.login('admin');
  await p.go(base + '/analytics');
  await p.has(reports.campaignComparison);
  await p.fill(reports.channel, 'FACEBOOK');
  await p.click(reports.apply);
  await p.has(reports.historicalBasis);
  const csv = await inBrowser(p, 'marketing/analytics/export?scopeId=company&channel=FACEBOOK');
  check('Campaign export is scoped and contains explicit aggregate report columns', csv.status === 200 &&
    csv.body.data.csv.includes('campaign_id') && !csv.body.data.csv.includes('@example.invalid'));
  await p.click(reports.scheduler);
  check('Operational health and historical schedule results are shown separately', await p.has(reports.operational) && await p.has(reports.schedulerBasis));
  check('Simulation and uncertain results remain distinct', (await p.text()).includes('Simulation') && (await p.text()).includes('Uncertain'));
  check('Preparation-reminder result appears in analytics', await p.has(reports.reminders) && (await p.text()).includes('Notified'));
  const scheduled = await inBrowser(p, 'marketing/analytics/schedules?scopeId=company&mode=DRY_RUN');
  check('Scheduler report contains completed checks for both uncertain and failed executions', scheduled.status === 200 &&
    ['UNCERTAIN', 'FAILED'].every(status => scheduled.body.data.items.some(item => item.status === status && item.mode === 'DRY_RUN')));
  const notices = await inBrowser(p, 'notifications?pageSize=30');
  check('Scheduler failure, uncertainty and existing reminder use the inbox', ['Campaign schedule failed','Campaign outcome uncertain','Marketing reminder:']
    .every(message => JSON.stringify(notices.body).includes(message)));

  const dealer = await b.page('dealer');
  await dealer.login('dealer_admin');
  const denied = await inBrowser(dealer, 'marketing/analytics/export?scopeId=company');
  check('Dealer cannot export company analytics', denied.status === 403);
  const staff = await b.page('staff');
  await staff.login('salesperson');
  const forbidden = await inBrowser(staff, 'marketing/studio/brand?scopeId=company');
  check('A staff role cannot access Studio', forbidden.status === 403);

  await p.ev("localStorage.setItem('i18nextLng','hi');localStorage.setItem('theme-storage',JSON.stringify({state:{isDarkMode:true},version:0}))");
  await p.view(375, 812, true);
  await p.go(base + '/content-studio');
  check('Studio shows Hindi in dark mode on mobile', await p.has(HI.studio.editor) && await p.ev("document.documentElement.classList.contains('dark')"));
  check('Studio does not overflow a mobile viewport', !(await p.overflow()).length);
  await p.go(base + '/analytics');
  check('Analytics remains usable in Hindi on mobile', await p.has(HI.reporting.filters) && !(await p.overflow()).length);
}

(async () => {
  const b = await launch();
  try {
    const p = await b.page('admin');
    if (mode === 'workflow') await workflow(p, b);
    else if (mode === 'analytics') await analytics(p, b);
    else {
      await p.login('admin');
      await p.go(base + '/content-studio');
      if (mode === 'ai-off') {
        check('Manual editing remains available with AI disabled', await p.has(studio.editor) && await p.has(studio.aiStatus.DISABLED));
        check('Generate is disabled', await p.ev("!!__btn(" + j(studio.generate) + ")?.disabled"));
      } else {
        const response = await inBrowser(p, 'marketing/studio/brand?scopeId=company');
        check('Global Marketing disable closes Studio', response.status === 503 && !(await p.text()).includes(studio.editor));
        await p.go('/admin/customers');
        await sleep(200);
        check('The underlying CRM remains accessible', (await p.text()).length > 100);
      }
    }
  } catch (error) {
    check('Phase 11 browser scenario', false, error.stack);
  } finally {
    check('No live delivery exists', await db.marketingDelivery.count({ where: { mode: 'LIVE' } }) === 0);
    check('No external browser requests', external.length === 0, external);
    await b.close();
    await db.$disconnect();
    console.log(mode, results.filter(x => x.ok).length + '/' + results.length);
    process.exit(results.every(x => x.ok) ? 0 : 1);
  }
})();
