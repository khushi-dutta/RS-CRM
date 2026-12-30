const { launch, check, results, external } = require('../phase6b-browser/lib.cjs');
const { runPdf } = require('./pdf.cjs');

const port = process.env.BROWSER_API_PORT || '4005';
const tag = process.env.P11_BROWSER_TAG;
const editor = "document.querySelector('.ant-drawer-open .ql-editor')";
const origin = 'http://127.0.0.1:' + port;
const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const stored = '<p><strong>Stored fixture {{name}}</strong> <a href="https://example.invalid/safe">safe link</a>' +
  ' <a href="fixture:disabled">unsupported link</a> <img src="' + image + '" alt="synthetic pixel"></p>' +
  '<iframe title="inert frame" src="about:blank"></iframe><p onclick="">plain text</p>';
const clipboard = '<ul><li><em>Clipboard fixture {{name}}</em></li></ul>' +
  '<iframe title="inert frame" src="about:blank"></iframe><a href="fixture:disabled">plain link</a>';

function api(page, method, suffix = '', body) {
  return page.ev("(async()=>{const token=JSON.parse(localStorage.getItem('slarcrm-auth'))?.state.accessToken;" +
    "const response=await fetch(" + JSON.stringify(origin + '/api/templates' + suffix) +
    ",{method:" + JSON.stringify(method) + ",headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}" +
    (body ? ',body:JSON.stringify(' + JSON.stringify(body) + ')' : '') +
    "}); return {status:response.status,data:(await response.json()).data};})()");
}

async function paste(page) {
  await page.clickEl(editor, 'rich text editor');
  await page.ev("(()=>{const target=" + editor + ";const range=document.createRange();range.selectNodeContents(target);" +
    "range.collapse(false);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);" +
    "const data=new DataTransfer();data.setData('text/html'," + JSON.stringify(clipboard) + ");" +
    "data.setData('text/plain','Clipboard fixture {{name}}');target.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));})()");
  await page.until(editor + "?.textContent.includes('Clipboard fixture')", 'pasted formatting');
}

async function drawerSecurity(page) {
  return page.ev("(()=>{const drawer=__root();return !drawer.querySelector('iframe,[onclick],a[href^=\"fixture:\"]');})()");
}

async function exercise(browser, role) {
  const page = await browser.page(role);
  const title = 'Phase 12B template ' + role + ' ' + tag;
  const type = role === 'calling_staff' ? 'BOTH' : 'EMAIL';
  const user = role === 'company_admin' ? 'admin' : role;
  await page.login(user);
  const fixture = await api(page, 'POST', '', { name: title, subject: 'Synthetic subject', type, body: stored, variables: ['name'] });
  check(role + ' stored template fixture', fixture.status === 201 && Boolean(fixture.data?.id));
  if (!fixture.data?.id) throw Error('Legacy template endpoint did not create its fixture');
  await page.go('/calling-staff/templates');
  await page.has(title);
  await page.clickEl("[...document.querySelectorAll('tr')].find(row=>row.textContent.includes(" + JSON.stringify(title) +
    "))?.querySelector('[aria-label=\"Edit template\"]')", 'edit stored template');
  await page.until("!!" + editor, 'rich editor mounted');
  const rich = await page.ev("(()=>{const element=" + editor + ";return element.querySelector('strong')?.textContent.includes('{{name}}')" +
    "&&!!element.querySelector('a[href=\"https://example.invalid/safe\"]')&&!!element.querySelector('img[src^=\"data:image/gif\"]');})()");
  check(role + ' stored rich text and safe link/image survived loading', rich);
  check(role + ' stored unsupported markup excluded from editor and preview', await drawerSecurity(page));
  await paste(page);
  check(role + ' pasted list formatting and placeholder survived', await page.ev(
    editor + "?.querySelector('li em')?.textContent.includes('{{name}}')"));
  check(role + ' pasted unsupported markup excluded from editor and preview', await drawerSecurity(page));
  await page.click('Save Template');
  await page.drawerClosed();
  const saved = await api(page, 'GET', '/' + fixture.data.id);
  const content = saved.data?.body || '';
  check(role + ' saved rich update and original formatting', saved.status === 200 && content.includes('Clipboard fixture {{name}}') &&
    content.includes('<ul>') && content.includes('Stored fixture {{name}}') && !/iframe|onclick=|fixture:disabled/i.test(content));

  if (role === 'company_admin') {
    await page.click('New Template', 'doc');
    await page.fill('Template Name', title + ' new');
    await page.clickEl("document.querySelector('#type')?.closest('.ant-select')?.querySelector('.ant-select-selector')", 'template channel');
    await page.clickEl("[...document.querySelectorAll('.ant-select-item-option')].find(e=>__v(e)&&__n(e.textContent)==='Email')", 'Email template');
    await page.fill('Email Subject', 'New synthetic subject');
    await page.until("!!" + editor, 'new template editor');
    await paste(page);
    await page.click('Save Template');
    await page.drawerClosed();
    const list = await api(page, 'GET');
    check('company administrator created a rich email template from the normal form', list.status === 200 &&
      list.data.some(row => row.name === title + ' new' && row.type === 'EMAIL' && row.body.includes('Clipboard fixture {{name}}')));
  }
  check(role + ' editor has no unhandled browser exceptions', !page.console.some(line => line.startsWith('EXCEPTION')));
  return { page, id: fixture.data.id };
}

(async () => {
  try {
    await runPdf();
    check('authenticated proposal and invoice PDF endpoints', true);
  } catch (error) {
    check('authenticated proposal and invoice PDF endpoints', false, error.message);
  }
  const browser = await launch();
  try {
    const [company, , dealer] = await Promise.all(['company_admin', 'calling_staff', 'dealer_admin'].map(role => exercise(browser, role)));
    check('dealer administrator cannot read a company template', (await api(dealer.page, 'GET', '/' + company.id)).status === 404);
    const denied = await browser.page('warehouse');
    await denied.login('warehouse');
    check('unrelated role cannot read legacy templates', (await api(denied, 'GET', '/' + company.id)).status === 403);
  } catch (error) {
    check('legacy template editor workflow', false, error.message);
  } finally {
    check('No external browser requests', external.length === 0, [...new Set(external)]);
    await browser.close();
    console.log('editor', results.filter(result => result.ok).length + '/' + results.length);
    process.exit(results.every(result => result.ok) ? 0 : 1);
  }
})();
