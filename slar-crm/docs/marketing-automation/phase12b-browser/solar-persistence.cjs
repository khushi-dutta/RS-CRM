const assert = require('node:assert/strict');
const { launch, check, results, sleep } = require('../phase6b-browser/lib.cjs');

const api = 'http://127.0.0.1:' + (process.env.BROWSER_API_PORT || '4005') + '/api';
const view = mode => 'document.querySelector(\'button[title="Press ' +
  (mode === '2D' ? '22' : '33') + ' for ' + mode + '"]\')';
const saved = "[...document.querySelectorAll('[role=status]')].some(e=>e.textContent.trim()==='Saved')";
const selectedRoof = "[...document.querySelectorAll('.panel-section-title')].some(e=>e.textContent.trim().toLowerCase()==='roof properties')";

async function installFixtures(page) {
  await page.s('Page.addScriptToEvaluateOnNewDocument', { source: '(' + String(function () {
    window.google = { maps: {
      Map: class { addListener() {} panTo() {} setZoom() {} },
      Marker: class { setMap() {} },
      Geocoder: class { geocode(_, done) { done([{ formatted_address: 'Synthetic solar site' }], 'OK'); } },
      ElevationService: class { getElevationForLocations(_, done) { done([{ elevation: 22 }], 'OK'); } },
      places: { Autocomplete: class { addListener() {} } },
      Animation: { DROP: 1 }, SymbolPath: { CIRCLE: 0 },
    } };
  }) + ')()' });

  const image = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const mapPaths = ['https://maps.googleapis.com/maps/api/staticmap?*',
    'http://127.0.0.1:' + (process.env.BROWSER_WEB_PORT || '3010') + '/api/staticmap?*'];
  let nextFailure;
  const responses = [];
  const fixtureErrors = [];
  const observe = page.on.bind(page);
  page.on = (method, event) => {
    observe(method, event);
    if (method === 'Network.responseReceived') {
      const url = new URL(event.response.url);
      const request = page.urls.get(event.requestId) || '';
      if (url.pathname === '/api/solar-projects' && request.startsWith('POST ')) responses.push(['save', event.response.status]);
      if (url.pathname === '/api/auth/refresh') responses.push(['refresh', event.response.status]);
    }
    if (method !== 'Fetch.requestPaused') return;
    const { requestId, request } = event;
    let action;
    if (mapPaths.some(path => request.url.startsWith(path.slice(0, -1)))) {
      action = page.s('Fetch.fulfillRequest', {
        requestId, responseCode: 200, body: image,
        responseHeaders: [
          { name: 'Content-Type', value: 'image/gif' },
          { name: 'Access-Control-Allow-Origin', value: '*' },
        ],
      });
    } else if (request.method === 'POST' && nextFailure) {
      const responseCode = nextFailure;
      nextFailure = undefined;
      action = page.s('Fetch.fulfillRequest', {
        requestId, responseCode,
        body: Buffer.from(JSON.stringify({ success: false, error: {
          code: responseCode === 401 ? 'TOKEN_EXPIRED' : 'TEST_UNAVAILABLE',
        } })).toString('base64'),
        responseHeaders: [
          { name: 'Content-Type', value: 'application/json' },
          { name: 'Access-Control-Allow-Origin', value: 'http://127.0.0.1:' + (process.env.BROWSER_WEB_PORT || '3010') },
          { name: 'Access-Control-Allow-Credentials', value: 'true' },
        ],
      });
    } else {
      action = page.s('Fetch.continueRequest', { requestId });
    }
    action.catch(error => fixtureErrors.push(error.message));
  };
  await page.s('Fetch.enable', { patterns: [...mapPaths, api + '/solar-projects']
    .map(urlPattern => ({ urlPattern, requestStage: 'Request' })) });
  await page.s('Network.setBlockedURLs', { urls: ['https://raw.githack.com/*', 'https://cdn.jsdelivr.net/*'] });
  return { failNext: status => { nextFailure = status; }, responses, fixtureErrors };
}

async function canvasClick(page, x, y) {
  await sleep(580);
  const target = await page.ev("(()=>{const box=document.querySelector('.konvajs-content').getBoundingClientRect();" +
    "return {x:Math.round(box.left+" + x + "*box.width),y:Math.round(box.top+" + y + "*box.height)};})()");
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await page.s('Input.dispatchMouseEvent', { type, ...target, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}

async function roof(page, points) {
  await page.clickEl('document.querySelector(\'button[title="Roof"]\')', 'roof toolbar');
  await page.click('Flat Roof', 'doc');
  for (const point of points) await canvasClick(page, ...point);
  await page.key('Enter', 13);
  await page.until(selectedRoof, 'selected roof properties');
}

function getProject(page, id) {
  return page.ev("(async()=>{const token=JSON.parse(localStorage.getItem('slarcrm-auth')).state.accessToken;" +
    "const response=await fetch(" + JSON.stringify(api + '/solar-projects/' + id) +
    ",{headers:{Authorization:'Bearer '+token}});const body=await response.json();return body.data?.project;})()");
}

async function setLocation(page) {
  await page.until("!!document.querySelector('input[placeholder=\"77.2090\"]')", 'site coordinate fields');
  await page.ev(`(()=>{
    const fields = [...document.querySelectorAll('input')].filter(el=>el.placeholder==='28.6139'||el.placeholder==='77.2090');
    for (const el of fields){
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,el.placeholder);
      el.dispatchEvent(new Event('input',{bubbles:true}));
    }
  })()`);
  await page.click('Go', 'doc');
  await page.click('Use This Location', 'doc');
}

async function verifyViewer(page, fixture) {
  const expect3D = "!!document.querySelector('.studio-canvas-area canvas')&&!document.querySelector('.konvajs-content')";
  const recenter = 'document.querySelector(\'button[title="Reset camera to default position"]\')';
  await page.clickEl(view('3D'), '3D mode with remote assets blocked');
  await page.until(expect3D, 'first 3D render');
  await page.clickEl(recenter, 'recenter online');
  await page.clickEl(view('2D'), 'return to 2D');
  await page.s('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await page.clickEl(view('3D'), '3D mode while offline');
  await page.until(expect3D, 'offline 3D canvas');
  await page.clickEl(recenter, 'recenter offline');
  const center = await page.ev("(()=>{const box=document.querySelector('.studio-canvas-area canvas').getBoundingClientRect();" +
    "return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)};})()");
  await page.s('Input.dispatchMouseEvent', { type: 'mouseWheel', ...center, deltaX: 0, deltaY: 980 });
  await sleep(900);
  check('offline lighting renders without requesting a remote HDR or showing an application error',
    ![...page.urls.values()].some(url => /\.hdr(?:[?#]|$)/.test(url)) &&
    !(await page.text()).includes('This page stopped working'));
  await page.shot('offline-solar-roof-and-module');
  await page.clickEl(view('2D'), 'recover 2D selection');
  await page.clickEl('document.querySelector(\'button[title="Select"]\')', 'select tool');
  await canvasClick(page, .68, .43);
  check('roof remains selectable after the offline 3D transition', await page.until(selectedRoof, 'roof properties'));
  check('no unhandled rendering exceptions or failed fixtures',
    !page.console.some(message => message.startsWith('EXCEPTION')) && !fixture.fixtureErrors.length);
}

async function main() {
  const browser = await launch();
  const page = await browser.page('salesperson');
  try {
    const fixture = await installFixtures(page);
    await page.login('salesperson');
    if (process.env.SOLAR_BROWSER_PROJECT_ID) {
      const id = process.env.SOLAR_BROWSER_PROJECT_ID;
      assert.match(id, /^[0-9a-f-]{36}$/);
      await page.go('/studio/' + id);
      await page.has('panels');
      await verifyViewer(page, fixture);
      return;
    }
    await page.go('/studio');
    await page.click('Residential', 'doc');
    await page.click('Continue', 'doc');
    await page.click('Continue', 'doc');
    await page.click('Finish Setup', 'doc');
    await setLocation(page);
    await page.clickEl('document.querySelector(\'button[title="Save Design (Ctrl+S)"]\')', 'manual save');
    await page.until("location.pathname.startsWith('/studio/')&&" + saved, 'manual Save-only project');
    const id = (await page.ev('location.pathname')).split('/').at(-1);
    check('normal login saves a fresh design and exposes its reloadable URL', (await getProject(page, id)).id === id);

    const beforeAutosave = fixture.responses.length;
    await roof(page, [[.37,.33],[.55,.33],[.55,.51],[.37,.51]]);
    await page.clickEl('document.querySelector(\'button[title="Module"]\')', 'module toolbar');
    await page.click('Add Module', 'doc');
    await canvasClick(page, .45, .42);
    await page.until(saved, 'autosave completed');
    const snapshot = (await getProject(page, id)).designData;
    check('autosave preserves the first roof and panel on the same project',
      snapshot.roofs.length === 1 && snapshot.subArrays[0]?.modules.length === 1 &&
      fixture.responses.slice(beforeAutosave).some(([kind, status]) => kind === 'save' && status === 200));
    assert.equal(snapshot.roofs.length, 1);

    fixture.failNext(503);
    await roof(page, [[.63,.37],[.76,.37],[.76,.51],[.63,.51]]);
    await page.has('The design could not be saved.');
    check('failed autosave leaves the current draft unsaved and the stored design intact',
      (await page.text()).includes('unsaved') && (await getProject(page, id)).designData.roofs.length === 1);

    fixture.failNext(401);
    const beforeRefresh = fixture.responses.length;
    await page.clickEl('document.querySelector(\'button[title="Save Design (Ctrl+S)"]\')', 'save after expiry');
    await page.until(saved, 'saved after central token refresh');
    check('expired access response renews the session and retries the same save', [
      ['save', 401], ['refresh', 200], ['save', 200],
    ].every(want => fixture.responses.slice(beforeRefresh).some(observed => JSON.stringify(observed) === JSON.stringify(want))));
    const updated = (await getProject(page, id)).designData;
    assert.equal(updated.roofs.length, 2);
    assert.deepEqual(updated.subArrays, snapshot.subArrays);

    await page.reload();
    await page.has('panels');
    const reloaded = (await getProject(page, id)).designData;
    check('normal reload reopens the authenticated project with identical roof and panel geometry',
      (await page.ev('location.pathname')) === '/studio/' + id &&
      JSON.stringify(reloaded.roofs) === JSON.stringify(updated.roofs) &&
      JSON.stringify(reloaded.subArrays) === JSON.stringify(updated.subArrays));

    await verifyViewer(page, fixture);
  } catch (error) {
    check('Solar Studio browser workflow', false, error.message);
  } finally {
    await browser.close();
    console.log('solar-persistence', results.filter(result => result.ok).length + '/' + results.length);
    process.exit(results.every(result => result.ok) ? 0 : 1);
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
