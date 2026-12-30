const { launch, check, results, sleep } = require('../phase6b-browser/lib.cjs');

async function mockEnvironment(page) {
  const pattern = 'https://raw.githack.com/pmndrs/drei-assets/*/hdri/potsdamer_platz_1k.hdr';
  const header = Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 2\n', 'ascii');
  const pixels = Buffer.from([96, 96, 96, 128, 128, 128, 128, 128, 160, 160, 160, 128, 112, 112, 112, 128]);
  const body = Buffer.concat([header, pixels]).toString('base64');
  const observe = page.on.bind(page);
  const mapPattern = 'http://127.0.0.1:' + (process.env.BROWSER_WEB_PORT || '3010') + '/api/staticmap?*';
  const image = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  let requests = 0;
  page.on = (method, data) => {
    observe(method, data);
    if (method !== 'Fetch.requestPaused') return;
    const lighting = data.request.url.endsWith('.hdr');
    if (lighting) requests++;
    page.s('Fetch.fulfillRequest', {
      requestId: data.requestId, responseCode: 200, body: lighting ? body : image,
      responseHeaders: [
        { name: 'Content-Type', value: lighting ? 'application/octet-stream' : 'image/gif' },
        { name: 'Access-Control-Allow-Origin', value: '*' },
      ],
    }).catch(error => page.console.push('error ' + error.message));
  };
  await page.s('Fetch.enable', { patterns: [pattern, mapPattern].map(urlPattern => ({ urlPattern, requestStage: 'Request' })) });
  return () => requests;
}

async function verifySave(page) {
  let status;
  const observe = page.on.bind(page);
  page.on = (method, data) => {
    observe(method, data);
    if (method === 'Network.responseReceived' && page.urls.get(data.requestId)?.startsWith('POST ') &&
        new URL(data.response.url).pathname === '/api/solar-projects') status = data.response.status;
  };
  await page.clickEl('document.querySelector(\'button[title="Save Design (Ctrl+S)"]\')', 'save design');
  for (let attempt = 0; status === undefined && attempt < 30; attempt++) await sleep(200);
  check('authenticated Solar Studio save', status === 200 || status === 201, status ?? 'no save response');
}

async function clickCanvas(page, x, y) {
  // Konva uses a shared double-click window that also switches the view mode.
  await sleep(600);
  await page.until("!!document.querySelector('.konvajs-content')", 'drawing canvas remains mounted', 5000);
  const point = await page.ev("(()=>{const box=document.querySelector('.konvajs-content').getBoundingClientRect();" +
    "return {x:Math.round(box.left+" + x + "*box.width),y:Math.round(box.top+" + y + "*box.height)};})()");
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await page.s('Input.dispatchMouseEvent', { type, ...point, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}

(async () => {
  const browser = await launch();
  const page = await browser.page('salesperson');
  try {
    await page.s('Network.setBlockedURLs', { urls: ['https://maps.googleapis.com/*', 'https://*.google.com/*'] });
    const requests = process.argv.includes('--mock-environment') ? await mockEnvironment(page) : undefined;
    await page.login('salesperson');
    await page.go('/studio');
    await page.click('Residential', 'doc');
    await page.click('Continue', 'doc');
    await page.click('Continue', 'doc');
    await page.click('Finish Setup', 'doc');
    await page.click('Cancel', 'doc');
    if (process.argv.includes('--save-only')) {
      await verifySave(page);
      return;
    }
    await page.clickEl('document.querySelector(\'button[title="Roof"]\')', 'roof toolbar');
    await page.click('Flat Roof', 'doc');
    for (const [x, y] of [[.38,.36],[.54,.36],[.54,.53],[.38,.53]]) await clickCanvas(page, x, y);
    await page.key('Enter', 13);
    const selectedRoof = "[...document.querySelectorAll('.panel-section-title')].some(element=>element.textContent.trim().toLowerCase()==='roof properties')";
    await page.until(selectedRoof, 'roof properties panel');
    check('completed and selected synthetic roof through normal controls', true);
    await page.clickEl('document.querySelector(\'button[title="Press 33 for 3D"]\')', '3D mode');
    await page.until("!!document.querySelector('.studio-canvas-area canvas')&&!document.querySelector('.konvajs-content')", '3D canvas', 15000);
    await page.key('Delete', 46);
    await page.clickEl('document.querySelector(\'button[title="Undo (Ctrl+Z)"]\')', 'undo deleted geometry');
    await page.clickEl('document.querySelector(\'button[title="Press 22 for 2D"]\')', '2D mode');
    await page.until("!!document.querySelector('.konvajs-content')", '2D canvas');
    await page.clickEl('document.querySelector(\'button[title="Select"]\')', 'select tool');
    await clickCanvas(page, .46, .43);
    await page.until(selectedRoof, 'restored roof properties panel');
    check('restored and reselected geometry after 3D and 2D transitions', true);
    check('geometry transition produced no unhandled browser exceptions', !page.console.some(line => line.startsWith('EXCEPTION')));
    if (requests) check('lighting asset supplied by synthetic fixture', requests() > 0);
  } catch (error) {
    check('solar geometry and selection workflow', false, {
      error: error.message,
      browserErrors: page.console.filter(line => /^(?:EXCEPTION|error |log )/.test(line)).slice(-8)
        .map(line => line.replace(/(https?:\/\/[^\s?]+)\?[^\s"]+/g, '$1?[redacted]')),
      errorBoundary: await page.ev("document.querySelector('[role=alert] h1')?.textContent || null").catch(() => null),
    });
  } finally {
    await browser.close();
    console.log('solar', results.filter(result => result.ok).length + '/' + results.length);
    process.exit(results.every(result => result.ok) ? 0 : 1);
  }
})();
