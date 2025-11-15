const LS_KEY = 'compmon_v1';
let state = {
  competitors: [], // {id,name,url,enabled,interval}
  updates: [],     // {id,compId,category,title,timestamp,meta}
  monitoring: false,
  freq: 10000
};

// load persist
function loadState() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state = Object.assign(state, parsed);
      // migrate older shapes
      if (!state.freq) state.freq = 10000;
    }
  } catch(e){ console.warn('load error',e) }
}
function saveState() {
  try { localStorage.setItem(LS_KEY, JSON.stringify({
    competitors: state.competitors,
    updates: state.updates,
    monitoring: state.monitoring,
    freq: state.freq
  })); } catch(e){ console.warn('save error', e) }
}

/* ------------------------------
   Utilities
   ------------------------------ */
const uid = (n=8) => Math.random().toString(36).slice(2,2+n);
const now = () => new Date().toISOString();

function relativeTime(ts) {
  const d = new Date(ts);
  const s = Math.floor((Date.now() - d.getTime())/1000);
  if (s<60) return `${s}s ago`;
  if (s<3600) return `${Math.floor(s/60)}m ago`;
  if (s<86400) return `${Math.floor(s/3600)}h ago`;
  return d.toLocaleString();
}

/* ------------------------------
   UI references
   ------------------------------ */
const competitorList = document.getElementById('competitorList');
const compNameInput = document.getElementById('compName');
const compUrlInput = document.getElementById('compUrl');
const addCompBtn = document.getElementById('addCompBtn');
const clearBtn = document.getElementById('clearBtn');
const freqInput = document.getElementById('freqInput');
const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const notifyPermBtn = document.getElementById('notifyPermBtn');
const updatesList = document.getElementById('updatesList');
const totalCount = document.getElementById('totalCount');
const activeComps = document.getElementById('activeComps');
const lastAlert = document.getElementById('lastAlert');
const alertLog = document.getElementById('alertLog');
const genBtn = document.getElementById('genBtn');
const screenshotBtn = document.getElementById('screenshotBtn');

/* ------------------------------
   Charts (vanilla canvas)
   ------------------------------ */

const barCanvas = document.getElementById('barChart');
const lineCanvas = document.getElementById('lineChart');
const BAR_CATS = ['pricing', 'release', 'campaign', 'general'];

function drawBarChart(counts) {
  const c = barCanvas;
  const ctx = c.getContext('2d');
  const DPR = window.devicePixelRatio || 1;
  c.width = c.clientWidth * DPR; c.height = 160 * DPR;
  ctx.clearRect(0,0,c.width,c.height);
  ctx.scale(DPR,DPR);

  const w = c.clientWidth;
  const h = 140;
  const padding = 20;
  const barW = (w - padding*2) / counts.length * 0.6;
  const max = Math.max(1, ...counts.map(x=>x.value));
  counts.forEach((d,i)=>{
    const x = padding + i*((w-padding*2)/counts.length) + ((w/counts.length)-barW)/2;
    const barH = (d.value / max) * (h - 40);
    ctx.fillStyle = d.color;
    roundRect(ctx, x, h - barH, barW, barH, 6, true);
    ctx.fillStyle = '#9fb3d6';
    ctx.font = '12px Arial';
    ctx.fillText(d.label + ' ('+d.value+')', x, h + 6);
  });
}

function drawLineChart(points) {
  const c = lineCanvas;
  const ctx = c.getContext('2d');
  const DPR = window.devicePixelRatio || 1;
  c.width = c.clientWidth * DPR; c.height = 160 * DPR;
  ctx.clearRect(0,0,c.width,c.height);
  ctx.scale(DPR,DPR);

  const w = c.clientWidth; const h=140; const padding=28;
  ctx.strokeStyle = 'rgba(109,40,217,0.9)'; ctx.lineWidth = 2;
  const max = Math.max(1, ...points.map(p=>p.count));
  ctx.beginPath();
  points.forEach((p,i)=>{
    const x = padding + (i/(points.length-1 || 1))*(w-padding*2);
    const y = h - (p.count/max)*(h-40);
    if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
  });
  ctx.stroke();

  // dots
  points.forEach((p,i)=>{
    const x = padding + (i/(points.length-1||1))*(w-padding*2);
    const y = h - (p.count/max)*(h-40);
    ctx.fillStyle = 'rgba(6,182,212,0.95)';
    ctx.beginPath(); ctx.arc(x,y,3,0,Math.PI*2); ctx.fill();
  });

  // x labels (last 6)
  ctx.fillStyle = '#9fb3d6'; ctx.font='12px Arial';
  const step = Math.ceil(points.length/6);
  for (let i=0;i<points.length;i+=step){
    const x = padding + (i/(points.length-1||1))*(w-padding*2);
    const label = new Date(points[i].ts).toLocaleTimeString().replace(/:\d+ /,' ');
    ctx.fillText(label, x-10, h+12);
  }
}

function roundRect(ctx, x, y, w, h, r, fill){
  ctx.beginPath();
  ctx.moveTo(x+r,y);
  ctx.arcTo(x+w,y,x+w,y+h,r);
  ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r);
  ctx.arcTo(x,y,x+w,y,r);
  ctx.closePath();
  if (fill) ctx.fill();
}

/* ------------------------------
   Monitoring scheduler
   ------------------------------ */
let timers = {}; // compId -> interval id

function startMonitoring() {
  if (state.monitoring) return;
  state.monitoring = true;
  state.freq = (Number(freqInput.value) || 10) * 1000;
  saveState();
  activateAll();
  updateControls();
}

function stopMonitoring() {
  state.monitoring = false;
  for (const id in timers) { clearInterval(timers[id]); }
  timers = {};
  saveState();
  updateControls();
}

function activateAll() {
  // create interval per enabled comp
  for (const comp of state.competitors) {
    if (comp.enabled) scheduleForComp(comp);
  }
  updateControls();
}

function scheduleForComp(comp) {
  if (timers[comp.id]) clearInterval(timers[comp.id]);
  const freq = comp.interval || state.freq || 10000;
  // immediate check
  pollCompetitor(comp);
  const t = setInterval(()=> pollCompetitor(comp), freq);
  timers[comp.id] = t;
}

/* ------------------------------
   Polling / fetching (simulated fallback)
   ------------------------------ */
async function pollCompetitor(comp) {
  // try real fetch if URL is provided and same-origin or CORS allows
  let text = null;
  if (comp.url) {
    try {
      const res = await fetch(comp.url, { method:'GET', mode:'cors' });
      if (res.ok && res.headers.get('content-type')?.includes('text/html')) {
        const html = await res.text();
        // extract title
        const m = html.match(/<title>([^<]+)<\/title>/i);
        const title = m ? m[1].trim() : (comp.name + ' update');
        text = title;
      } else {
        // if not html, fallback
        text = null;
      }
    } catch(err) {
      // CORS or network: fallback
      console.debug('fetch failed (likely CORS) for', comp.url, err.message);
      text = null;
    }
  }
  if (!text) {
    // simulated
    text = simulateText(comp);
  }
  // classify & record
  const category = classifyText(text);
  const u = {
    id: uid(10),
    compId: comp.id,
    compName: comp.name,
    category,
    title: text,
    timestamp: now(),
    meta: { url: comp.url || null }
  };
  state.updates.unshift(u);
  // keep reasonable size
  if (state.updates.length > 1000) state.updates = state.updates.slice(0,1000);
  saveState();
  renderUpdates();
  updateKPIs();
  maybeAlert(u);
  refreshCharts();
}

/* ------------------------------
   Classification (simple heuristics)
   ------------------------------ */
function classifyText(text) {
  const t = (text||'').toLowerCase();
  if (t.includes('price') || t.includes('$') || t.match(/\d+%/)) return 'pricing';
  if (t.includes('launch') || t.includes('released') || t.includes('now available') || t.match(/v\d+\./)) return 'release';
  if (t.includes('campaign') || t.includes('promo') || t.includes('discount')) return 'campaign';
  return 'general';
}

/* ------------------------------
   Simulated text generator
   ------------------------------ */
function simulateText(comp) {
  const templates = [
    `${comp.name} reduced Pro Plan price by 20%.`,
    `${comp.name} launched version 2.1 with AI features.`,
    `${comp.name} kicked off a new marketing campaign targeting SMB.`,
    `${comp.name} published a blog about product strategy.`,
    `${comp.name} offering limited-time 15% discount on annual plan.`,
    `${comp.name} released security patch v1.0.3.`
  ];
  return templates[Math.floor(Math.random()*templates.length)];
}

/* ------------------------------
   Alerts & notifications
   ------------------------------ */
let alertHistory = [];

function maybeAlert(update) {
  const highImpact = (update.category === 'pricing' || update.category === 'release');
  if (!highImpact) return;
  const msg = `${update.compName}: ${update.title}`;
  const alert = { id: uid(8), msg, level: update.category, ts: now() };
  alertHistory.unshift(alert);
  if (alertHistory.length>50) alertHistory.pop();
  lastAlert.innerText = `${alert.level.toUpperCase()} • ${relativeTime(alert.ts)}`;
  const node = document.createElement('div');
  node.style.padding='8px'; node.style.marginTop='8px'; node.style.borderRadius='8px';
  node.style.background = update.category==='pricing' ? 'rgba(239,68,68,0.08)' : 'rgba(16,185,129,0.06)';
  node.innerHTML = `<strong>${update.category.toUpperCase()}</strong>: ${escapeHtml(update.title)} <div class="muted-sm">${relativeTime(alert.ts)}</div>`;
  alertLog.prepend(node);

  // browser notification
  if (Notification.permission === 'granted') {
    try {
      const n = new Notification(`${update.compName} — ${update.category}`, { body: update.title });
      // sound
      playPing();
    } catch(e){ console.warn('notif err', e) }
  }
}

/* ------------------------------
   Sound for notifications
   ------------------------------ */
function playPing(){
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine'; o.frequency.value = 520;
  g.gain.value = 0.02;
  o.connect(g); g.connect(ctx.destination);
  o.start();
  setTimeout(()=>{ o.stop(); ctx.close(); }, 120);
}

/* ------------------------------
   UI render functions
   ------------------------------ */
function renderCompetitors() {
  competitorList.innerHTML = '';
  for (const comp of state.competitors.slice().reverse()) {
    const item = document.createElement('div');
    item.className = 'competitor-item';
    item.innerHTML = `
      <div class="comp-meta">
        <div style="width:10px;height:10px;border-radius:3px;background:linear-gradient(90deg,var(--accent),var(--accent-2))"></div>
        <div>
          <div class="comp-name">${escapeHtml(comp.name)}</div>
          <div class="comp-url">${escapeHtml(comp.url || '—')}</div>
        </div>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <button class="btn ghost small toggleBtn">${comp.enabled ? 'Disable' : 'Enable'}</button>
        <button class="btn ghost small removeBtn">Remove</button>
      </div>
    `;
    // attach events
    item.querySelector('.removeBtn').onclick = ()=> {
      if (!confirm('Remove competitor '+comp.name+'?')) return;
      state.competitors = state.competitors.filter(c=>c.id!==comp.id);
      // stop interval
      if (timers[comp.id]) { clearInterval(timers[comp.id]); delete timers[comp.id]; }
      saveState();
      renderCompetitors(); updateKPIs();
    };
    item.querySelector('.toggleBtn').onclick = ()=> {
      comp.enabled = !comp.enabled;
      saveState();
      if (comp.enabled && state.monitoring) scheduleForComp(comp);
      if (!comp.enabled && timers[comp.id]) { clearInterval(timers[comp.id]); delete timers[comp.id]; }
      renderCompetitors(); updateKPIs();
    };
    competitorList.appendChild(item);
  }
  document.getElementById('activeComps').innerText = state.competitors.filter(c=>c.enabled).length;
}

function renderUpdates() {
  updatesList.innerHTML = '';
  for (const u of state.updates.slice(0,200)) {
    const node = document.createElement('div');
    node.className = 'update';
    node.innerHTML = `
      <div class="u-head">
        <div>
          <div class="u-title">${escapeHtml(u.title)}</div>
          <div class="u-meta">${escapeHtml(u.compName)} • ${relativeTime(u.timestamp)}</div>
        </div>
        <div style="text-align:right">
          <div class="chip ${u.category}">${u.category.toUpperCase()}</div>
          <div style="margin-top:8px; font-size:12px; color:var(--muted)">${u.meta.url ? '<a href="'+escapeAttr(u.meta.url)+'" target="_blank" style="color:#9fb3d6;text-decoration:none">open</a>' : ''}</div>
        </div>
      </div>
    `;
    updatesList.appendChild(node);
  }
  totalCount.innerText = state.updates.length;
}

/* ------------------------------
   Charts helpers
   ------------------------------ */
function refreshCharts(){
  const counts = BAR_CATS.map(cat => ({
    label: cat,
    value: state.updates.filter(u=>u.category===cat).length,
    color: cat==='pricing'? '#ef4444' : cat==='release'? '#10b981' : cat==='campaign'? '#6366f1' : '#9ca3af'
  }));
  drawBarChart(counts);

  // activity over time (bucket into recent N buckets)
  const points = [];
  const nowMs = Date.now();
  const bucketMs = 1000 * Math.max(5, (Number(freqInput.value) || 10));
  // create last 20 buckets
  for (let i=19;i>=0;i--){
    const start = nowMs - i*bucketMs;
    const end = start + bucketMs;
    const cnt = state.updates.filter(u=> {
      const t = new Date(u.timestamp).getTime();
      return t >= start && t < end;
    }).length;
    points.push({ ts: start, count: cnt });
  }
  drawLineChart(points);
}

/* ------------------------------
   events & bindings
   ------------------------------ */
addCompBtn.onclick = ()=>{
  const name = (compNameInput.value||'').trim();
  const url = (compUrlInput.value||'').trim();
  if (!name) { alert('Please enter competitor name'); return; }
  const comp = { id: uid(10), name, url: url||null, enabled: true, interval: null };
  state.competitors.push(comp);
  compNameInput.value=''; compUrlInput.value='';
  saveState(); renderCompetitors(); updateKPIs();
  if (state.monitoring) scheduleForComp(comp);
};

clearBtn.onclick = ()=>{
  if (!confirm('Clear all stored data (competitors and updates)?')) return;
  state = { competitors: [], updates: [], monitoring: false, freq: 10000 };
  saveState(); renderAll();
  stopMonitoring();
};

startBtn.onclick = ()=> startMonitoring();
stopBtn.onclick = ()=> stopMonitoring();

notifyPermBtn.onclick = async ()=>{
  if (!('Notification' in window)) { alert('Notifications not supported'); return; }
  if (Notification.permission === 'granted') { alert('Already allowed'); return; }
  const p = await Notification.requestPermission();
  if (p === 'granted') alert('Permission granted — you will receive alerts while page is open.');
};

/* manual generate */
genBtn.onclick = ()=>{
  // pick a random enabled or first comp
  const comp = state.competitors.find(c=>c.enabled) || state.competitors[0];
  if (!comp) { alert('Add a competitor first'); return; }
  pollCompetitor(comp);
};

/* export JSON */
screenshotBtn.onclick = ()=>{
  const blob = new Blob([JSON.stringify(state, null, 2)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'compmon_export_'+(new Date().toISOString().slice(0,19))+'.json';
  a.click();
  URL.revokeObjectURL(url);
};

/* keyboard shortcut: G to generate */
document.addEventListener('keydown', (e)=>{
  if (e.key.toLowerCase() === 'g') { genBtn.click(); }
});

/* ------------------------------
   small helpers & escape
   ------------------------------ */
function escapeHtml(s){ return (s||'').toString().replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function escapeAttr(s) { return escapeHtml(s).replace(/"/g,'&quot;'); }

/* ------------------------------
   initial render & restore
   ------------------------------ */
function updateKPIs() {
  totalCount.innerText = state.updates.length;
  activeComps.innerText = state.competitors.filter(c=>c.enabled).length;
  renderCompetitors();
  renderUpdates();
  refreshCharts();
}

function renderAll() { renderCompetitors(); renderUpdates(); refreshCharts(); }

loadState();
renderAll();

// monitoring auto-start if it was running
freqInput.value = (state.freq/1000) || 10;
if (state.monitoring) { startMonitoring(); }

/* helper to update controls UI (disabled/enabled) */
function updateControls(){
  startBtn.disabled = !!state.monitoring;
  stopBtn.disabled = !state.monitoring;
  if (state.monitoring) startBtn.style.opacity = 0.6; else startBtn.style.opacity = 1;
}

/* On unload save */
window.addEventListener('beforeunload', ()=> saveState() );
