/* Isolated Chromium regression checks. Uses fake location/share APIs; never calls or sends. */
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, extname } from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const root = resolve(import.meta.dirname, '..');
const profile = await mkdtemp(join(tmpdir(), 'campus-discreet-'));
let revision = '', failAsset = false, offline = false;
const server = createServer(async (req, res) => {
  if (offline) { req.socket.destroy(); return; }
  const name = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
  if (failAsset && name === 'options.js') { res.writeHead(503).end(); return; }
  try {
    let data = await readFile(join(root, name));
    if (name === 'sw.js') data = Buffer.from(data.toString().replace(/const VERSION = "([^"]+)"/, (_, v) => `const VERSION = "${v}${revision}"`));
    res.setHeader('Content-Type', ({'.js':'application/javascript','.html':'text/html','.css':'text/css','.json':'application/json'})[extname(name)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store'); res.end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const chrome = spawn(process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'], {stdio:['ignore','ignore','pipe']});
let socket; let count = 0;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
async function until(fn, label, timeout=12000) { const start=Date.now(); while(Date.now()-start<timeout) { try { if(await fn()) return; } catch {} await sleep(100); } throw Error(`Timeout: ${label}`); }
try {
  let debug=''; chrome.stderr.on('data',b=>debug+=b);
  await until(()=>debug.includes('DevTools listening on '),'Chrome start');
  const browserUrl=debug.match(/DevTools listening on (ws:\/\/\S+)/)[1];
  const port=new URL(browserUrl).port;
  const tabs=await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise(r=>socket.addEventListener('open',r,{once:true}));
  let seq=0; const pending=new Map(); const exceptions=[];
  socket.addEventListener('message',e=>{const m=JSON.parse(e.data); if(m.id) {const p=pending.get(m.id); pending.delete(m.id); m.error?p.reject(Error(m.error.message)):p.resolve(m.result);} if(m.method==='Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.text);});
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
  const check=async(label,expression)=>{assert.equal(await evaluate(expression),true,label);console.log(`PASS ${++count}: ${label}`);};
  const nav=async path=>{await send('Page.navigate',{url:origin+path});await until(()=>evaluate(`location.pathname===${JSON.stringify(path)} && document.readyState==='complete'`),`navigate ${path}`);};
  await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
  await send('Network.setBlockedURLs',{urls:['*unpkg.com*','*googleapis.com*','*gstatic.com*','*open-meteo.com*','*openstreetmap.org*','*overpass*']});
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.geoCalls=0;window.geoMode='pending';Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,fail){window.geoCalls++;window.pendingGeo=ok;if(window.geoMode==='denied')fail({code:1});if(window.geoMode==='good')ok({coords:{latitude:28,longitude:77,accuracy:25},timestamp:Date.now()});}}});Object.defineProperty(navigator,'share',{value:async()=>{throw new DOMException('Cancelled','AbortError')}});`});
  await nav('/options.html');
  await until(()=>evaluate('!!navigator.serviceWorker.controller'),'direct visit offline setup');
  await check('direct visit caches required page assets',`(async()=>{const keys=await caches.keys();const c=await caches.open(keys.find(k=>k.startsWith('campussos-static-')));return (await Promise.all(['options.html','options.js','styles.css','lib/location-core.js'].map(p=>c.match(new URL(p,location.href).href)))).every(Boolean)})()`);
  await check('no automatic location; update control hidden',`geoCalls===0 && getComputedStyle(document.getElementById('quietUpdate')).display==='none'`);
  await evaluate(`geoMode='denied';document.getElementById('quietLocate').click()`);
  await check('denial permits retry and disables location actions',`!document.getElementById('quietLocate').disabled && document.getElementById('quietShare').disabled && document.getElementById('quietStatus').textContent.includes('not obtained')`);
  await evaluate(`geoMode='good';document.getElementById('quietLocate').click();document.getElementById('quietShare').click()`);
  await check('cancelled sharing reports cancellation',`document.getElementById('quietStatus').textContent==='Sharing cancelled.'`);
  await evaluate(`geoMode='pending';document.getElementById('quietLocate').click();window.oldGeo=pendingGeo`);
  await check('pending retry clears stale coordinates',`document.getElementById('quietCopyCoords').disabled && !document.getElementById('quietLocation').textContent.includes('28.000000')`);
  await until(()=>evaluate(`document.getElementById('quietStatus').textContent.includes('timed out')`),'permission timeout',17000);
  await evaluate(`oldGeo({coords:{latitude:1,longitude:2,accuracy:1},timestamp:Date.now()})`);
  await check('late location callback ignored after timeout',`document.getElementById('quietShare').disabled && !document.getElementById('quietLocation').textContent.includes('1.000000')`);
  await nav('/index.html'); await nav('/options.html');
  await evaluate(`document.getElementById('quietLandmark').value='PRIVATE TEST';geoMode='pending';document.getElementById('quietLocate').click();document.getElementById('quickExit').click()`);
  await until(()=>evaluate(`location.pathname==='/index.html' && document.readyState==='complete'`),'quick exit');
  await evaluate('history.back()');await sleep(400);
  await check('Back after quick exit does not reopen options',`location.pathname==='/index.html'`);
  await nav('/options.html');
  await evaluate(`document.getElementById('quietLandmark').value='PRIVATE BACK TEST';geoMode='good';document.getElementById('quietLocate').click();location.href='index.html'`);
  await until(()=>evaluate(`location.pathname==='/index.html' && document.readyState==='complete'`),'ordinary leave');
  await evaluate('history.back()');await until(()=>evaluate(`location.pathname==='/options.html' && document.readyState==='complete'`),'Back restore');
  await check('Back restore clears landmarks and location',`document.getElementById('quietLandmark').value==='' && document.getElementById('quietShare').disabled`);
  revision='-failed';failAsset=true;
  await evaluate(`(async()=>{const r=await navigator.serviceWorker.getRegistration();window.failedWorker=null;r.addEventListener('updatefound',()=>{const w=r.installing;w.addEventListener('statechange',()=>{if(w.state==='redundant')window.failedWorker=true})},{once:true});await r.update()})()`);
  await until(()=>evaluate('window.failedWorker===true'),'failed install');
  await check('failed update keeps previous cache and metadata',`(async()=>{const keys=await caches.keys();const m=await (await (await caches.open('campussos-meta')).match(new URL('__campus-sos-cache',location.href))).json();return !keys.some(k=>k.endsWith('-failed'))&&!m.version.endsWith('-failed')})()`);
  failAsset=false;revision='-updated';
  await evaluate(`(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update()})()`);
  await until(()=>evaluate(`!document.getElementById('quietUpdate').hidden`),'waiting update');
  await check('waiting update does not change active metadata',`(async()=>{const m=await (await (await caches.open('campussos-meta')).match(new URL('__campus-sos-cache',location.href))).json();return !m.version.endsWith('-updated')})()`);
  await evaluate(`document.getElementById('quietUpdate').click()`);
  await until(()=>evaluate(`document.readyState==='complete' && !document.getElementById('quietUpdate').hidden===false && document.getElementById('quietLandmark').value===''`),'update reload');
  await check('update activation removes old cache',`(async()=>{const k=(await caches.keys()).filter(k=>k.startsWith('campussos-static-'));return k.length===1&&k[0].endsWith('-updated')})()`);
  offline=true;
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await nav('/options.html');
  await check('offline reload preserves discreet page and actions',`document.title==='Options — Campus SOS' && document.getElementById('quietCopyMessage')!==null && !navigator.onLine`);
  await evaluate(`CampusLocationCore.copyText=async()=>false;document.getElementById('quietLandmark').value='OFFLINE TEST';document.getElementById('quietCopyMessage').click()`);
  await check('offline copy fallback includes manual landmark',`!document.getElementById('quietFallback').hidden && document.getElementById('quietCopyText').value.includes('OFFLINE TEST')`);
  await evaluate(`document.getElementById('quickExit').click()`);await until(()=>evaluate(`location.pathname==='/index.html' && document.readyState==='complete'`),'offline exit');
  await check('offline exit serves dashboard rather than options',`!!document.getElementById('dashboard') && !document.getElementById('quietLocate')`);
  assert.deepEqual(exceptions,[]);console.log(`PASS ${++count}: no uncaught browser errors`);
  console.log(`${count} checks passed. No calls, messages or real geolocation used.`);
} finally {
  socket?.close(); chrome.kill();server.closeAllConnections();await new Promise(r=>server.close(r));await sleep(500);await rm(profile,{recursive:true,force:true});
}
