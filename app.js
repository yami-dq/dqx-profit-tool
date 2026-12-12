const STORAGE_KEY = "dqx-profit-v7.7";
const PREV75_KEY = "dqx-profit-v7.5";
const PREV74_KEY = "dqx-profit-v7.4";
const PREV73_KEY = "dqx-profit-v7.3";
const PREV72_KEY = "dqx-profit-v7.2";
const PREV_KEY = "dqx-profit-v7";
const LEGACY_KEY = "dqx-profit-v5";
const yen = new Intl.NumberFormat("ja-JP");

const state = {
  activeMode: "kisei", activeTab: "counter", soundEnabled: true,
  modes: {
    kisei: { label:"輝晶核", saleMethod:"bazaar", prices:{core:1280000,fragment:15000,cell:103000}, mealRuns:7, targetProfit:500000, drops:[], timing:{mealStart:null,battleStart:null,laps:[],cotton:[],mealEnd:null,pausedAt:null,pausedTotal:0} },
    senkisei: { label:"閃輝晶核", saleMethod:"bazaar", prices:{core:0,fragment:0,cell:0}, mealRuns:5, targetProfit:500000, drops:[], timing:{mealStart:null,battleStart:null,laps:[],cotton:[],mealEnd:null,pausedAt:null,pausedTotal:0} }
  }
};

function currentMode(){ return state.modes[state.activeMode]; }
function feeRate(mode=currentMode()){ return mode.saleMethod === "moomon" ? 1 : .95; }

function loadState(){
  const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(PREV75_KEY) || localStorage.getItem(PREV74_KEY) || localStorage.getItem(PREV73_KEY) || localStorage.getItem(PREV72_KEY)||localStorage.getItem(PREV_KEY) || localStorage.getItem(LEGACY_KEY);
  if(!raw) return;
  try{
    const p=JSON.parse(raw);
    if(p.activeMode) state.activeMode=p.activeMode;
    if(typeof p.soundEnabled === "boolean") state.soundEnabled=p.soundEnabled;
    for(const key of ["kisei","senkisei"]){
      if(!p.modes?.[key]) continue;
      const old=p.modes[key];
      state.modes[key]={...state.modes[key],...old,prices:{...state.modes[key].prices,...(old.prices||{})},drops:Array.isArray(old.drops)?old.drops:[],timing:{...state.modes[key].timing,...(old.timing||{})}};
      alignLaps(state.modes[key]);
    }
  }catch(e){}
}
// v7.38: ラップ（各戦闘の経過時間）を戦闘と同じ並びにそろえる。
// 以前は「入力後に計測開始」でラップだけが消え、後ろの戦闘と番号がずれていた。ずれた分は先頭に「時間なし」を補う。
function alignLaps(m){
  const t=m.timing; if(!Array.isArray(t.laps)) t.laps=[];
  const d=m.drops.length;
  if(t.laps.length<d) t.laps=Array(d-t.laps.length).fill(null).concat(t.laps);
  else if(t.laps.length>d) t.laps=t.laps.slice(0,d);
}
// 計測中に入力した戦闘だけを数える（時給と平均1戦時間はこの分で計算する）
function timedStats(m=currentMode()){
  let n=0,profit=0; m.drops.forEach((r,i)=>{ if(m.timing.laps[i]!=null){ n++; profit+=battleProfit({number:i+1,result:r},m); } });
  return {n,profit};
}
function saveState(){ localStorage.setItem(STORAGE_KEY,JSON.stringify(state)); }

function counts(drops=currentMode().drops){
  return drops.reduce((a,d)=>{ if(d in a) a[d]++; return a; },{"45":0,"75":0,core:0,wipe:0});
}
function successfulEntries(drops=currentMode().drops){ const c=counts(drops); return c["45"]+c["75"]+c.core; }
function battleRecords(drops=currentMode().drops){
  return drops.map((result,index)=>({number:index+1,result}));
}
function completedBattles(drops=currentMode().drops){ return drops.length; }
function startedBattles(drops=currentMode().drops){ return drops.length; }
function battleProfit(battle,mode=currentMode()){
  const m=expectedModel();
  const result=battle.result;
  const fragments=result==="45"?45:result==="75"?75:0;
  const cores=result==="core"?1:0;
  const sales=(cores+fragments/m.exchangeRate)*mode.prices.core*feeRate(mode);
  const perBattleCellCost=(m.cellsPerMochi/m.resultsPerMochi)*mode.prices.cell;
  return sales-perBattleCellCost;
}
function currentActualProfit(mode=currentMode()){ return battleRecords(mode.drops).reduce((sum,b)=>sum+battleProfit(b,mode),0); }
function expectedModel(){ return { fragmentsPerResult:54, corePerResult:.1, resultsPerMochi:4, cellsPerMochi:30, exchangeRate:99 }; }
function calcExpectedProfit(cellPrice=currentMode().prices.cell, mode=currentMode()){
  const m=expectedModel(), fee=feeRate(mode), results=mode.mealRuns*m.resultsPerMochi;
  const cores=(m.fragmentsPerResult*results/m.exchangeRate)+(m.corePerResult*results);
  return cores*mode.prices.core*fee - mode.mealRuns*m.cellsPerMochi*cellPrice;
}
function cellLimitForProfit(target,mode=currentMode()){
  if(mode.mealRuns<=0) return 0;
  const m=expectedModel(), results=mode.mealRuns*m.resultsPerMochi;
  const cores=(m.fragmentsPerResult*results/m.exchangeRate)+(m.corePerResult*results);
  const sales=cores*mode.prices.core*feeRate(mode);
  return Math.max(0,(sales-target)/(mode.mealRuns*m.cellsPerMochi));
}

function setMode(mode){ state.activeMode=mode; saveState(); render(); }
function setTab(tab){ state.activeTab=tab; render(); }
function setSaleMethod(method){ currentMode().saleMethod=method; saveState(); render(); }
function setSoundEnabled(v){ state.soundEnabled=v; saveState(); }
function changeMealRuns(delta){ currentMode().mealRuns=Math.max(1,Math.min(99,currentMode().mealRuns+delta)); saveState(); render(); }

let audioCtx;
let audioPrimed=false;
function ensureAudioContext(){
  const AudioContextClass=window.AudioContext||window.webkitAudioContext;
  if(!AudioContextClass) return null;
  if(!audioCtx || audioCtx.state==="closed") audioCtx=new AudioContextClass({latencyHint:"interactive"});
  return audioCtx;
}
async function unlockAudio(){
  if(!state.soundEnabled) return null;
  try{
    const ctx=ensureAudioContext();
    if(!ctx) return null;
    if(ctx.state==="suspended") await ctx.resume();
    if(!audioPrimed && ctx.state==="running"){
      const o=ctx.createOscillator(),g=ctx.createGain();
      g.gain.setValueAtTime(.00001,ctx.currentTime);
      o.connect(g);g.connect(ctx.destination);
      o.start(ctx.currentTime);o.stop(ctx.currentTime+.012);
      audioPrimed=true;
    }
    return ctx;
  }catch(e){ return null; }
}
async function playConfirmSound(){
  if(!state.soundEnabled) return;
  const ctx=await unlockAudio();
  if(!ctx || ctx.state!=="running") return;
  try{
    const o=ctx.createOscillator(),g=ctx.createGain(),now=ctx.currentTime;
    o.type="sine";o.frequency.setValueAtTime(720,now);
    g.gain.setValueAtTime(.001,now);
    g.gain.exponentialRampToValueAtTime(.06,now+.006);
    g.gain.exponentialRampToValueAtTime(.001,now+.075);
    o.connect(g);g.connect(ctx.destination);o.start(now);o.stop(now+.08);
  }catch(e){}
}
// iOS/PWA: resume/prime audio directly from each user gesture.
function primeAudioFromGesture(){ unlockAudio(); }
document.addEventListener("pointerdown",primeAudioFromGesture,{passive:true});
document.addEventListener("touchstart",primeAudioFromGesture,{passive:true});
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible") audioPrimed=false;
});
function fmtDuration(ms){ if(!Number.isFinite(ms)||ms<0) return "-"; const sec=Math.round(ms/1000),m=Math.floor(sec/60),s=sec%60; return `${m}:${String(s).padStart(2,"0")}`; }
// 一時停止中の時間を除いた実計測時間（ms）。わたあめ残り時間は実時間で進むため対象外。
function isMeasuring(t=currentMode().timing){ return !!(t.mealStart && !t.mealEnd); }
function isPaused(t=currentMode().timing){ return isMeasuring(t) && t.pausedAt!=null; }
function activeElapsed(t=currentMode().timing,now=Date.now()){
  if(!t.mealStart) return null;
  const end=t.mealEnd||(t.pausedAt!=null?t.pausedAt:now);
  return Math.max(0,end-t.mealStart-(t.pausedTotal||0));
}
function resumeTiming(t,now=Date.now()){ if(t.pausedAt!=null){ t.pausedTotal=(t.pausedTotal||0)+(now-t.pausedAt); t.pausedAt=null; } }
function startBattle(){ const m=currentMode(), now=Date.now(); if(isMeasuring(m.timing)){showToast(isPaused(m.timing)?"一時停止中です（再開で続行）":"計測中です");return;} m.timing.mealStart=now;m.timing.mealEnd=null;m.timing.battleStart=null;m.timing.laps=m.drops.map(()=>null);m.timing.cotton=[];m.timing.pausedAt=null;m.timing.pausedTotal=0; saveState(); playConfirmSound(); render(); if(m.drops.length) showToast(`入力済みの${m.drops.length}戦は時間に含めず、ここからの戦闘で時給を計算します`,3600); }
function togglePause(){
  const t=currentMode().timing, now=Date.now();
  if(!isMeasuring(t)){showToast("計測が始まっていません");return;}
  if(t.pausedAt!=null){ resumeTiming(t,now); showToast("計測を再開しました"); }
  else { t.pausedAt=now; showToast("計測を一時停止しました"); }
  saveState(); playConfirmSound(); renderTiming();
}
function useCotton(){ const m=currentMode(); if(state.activeMode!=="senkisei") return; if(!m.timing.mealStart || m.timing.mealEnd){showToast("先に計測開始してください");return;} const now=Date.now();m.timing.cotton.push(now-m.timing.mealStart);saveState();playConfirmSound();renderTiming();showToast("わたあめ効果を15:00に更新"); }
function finishMeal(){ const m=currentMode(); if(!m.timing.mealStart || m.timing.mealEnd){showToast("計測が始まっていません");return;} const now=Date.now(); resumeTiming(m.timing,now); m.timing.mealEnd=now;m.timing.battleStart=null;saveState();playConfirmSound();render(); }
function addDrop(type){
  const m=currentMode(), now=Date.now(); m.drops.push(type);
  if(isPaused(m.timing)){ resumeTiming(m.timing,now); showToast("計測を再開しました"); }
  m.timing.laps.push(isMeasuring(m.timing) ? activeElapsed(m.timing,now) : null);
  saveState(); playConfirmSound(); flashInput(type); render();
}
function undoLast(){ if(!currentMode().drops.length) return; const m=currentMode();m.drops.pop();m.timing.laps.pop();saveState();render(); }
// v7.37: リセット時に「履歴に保存してリセット / 保存せずにリセット」を選ぶ
function clearRun(m=currentMode()){ m.drops=[];m.timing={mealStart:null,battleStart:null,laps:[],cotton:[],mealEnd:null,pausedAt:null,pausedTotal:0}; saveState(); render(); }
function resetRun(){
  const m=currentMode();
  if(!m.drops.length){ if(!confirm(`${m.label} の計測をリセットしますか？\n（戦闘の記録はまだないので、履歴には保存されません）`)) return; clearRun(m); return; }
  const r=summarizeRun(state.activeMode);
  const partial=r.work&&r.workN<r.n;
  resetSummary.innerHTML=`${m.label}　${r.n}戦<br>利益 <strong class="${r.profit>=0?"hist-pos":"hist-neg"}">${signedG(r.profit)}</strong>${r.work?`<br>作業時間 ${fmtLong(r.work)}${partial?`（計測していた${r.workN}戦分）`:""}　時給 ${signedG(r.workProfit*3600000/r.work)}/h`:""}<br>価格設定は残ります。`;
  const odd=r.work?timeOddness(r):null;
  resetWarn.hidden=!odd; if(odd) resetWarn.innerHTML=odd;
  resetTimeRow.hidden=!r.work; resetKeepTime.checked=!odd;
  resetModal.classList.remove("hidden");
}
function closeReset(){ resetModal.classList.add("hidden"); }
function confirmReset(save){
  const key=state.activeMode, m=currentMode();
  const snap={mode:key,drops:m.drops.slice(),timing:JSON.parse(JSON.stringify(m.timing)),histId:null};
  if(save){
    const rec=summarizeRun(key);
    if(!resetKeepTime.checked||!rec.work){ rec.work=null; rec.workN=0; rec.workProfit=null; }
    if(!addHistory(rec)) return;
    snap.histId=rec.id; requestPersist().then(renderStorageStatus);
  }
  closeReset(); clearRun(m);
  showUndo(save?"履歴に保存してリセットしました":"保存せずにリセットしました",snap);
}
// 1戦あたりの時間がいつもと大きく違うときに理由を返す（自分の履歴が3件以上あればそれと比べる）
function timeOddness(r){
  const per=r.work/Math.max(1,r.workN);
  const past=loadHistory().filter(x=>x.mode===r.mode&&x.work&&(x.workN??x.n)>0).map(x=>x.work/(x.workN??x.n)).sort((a,b)=>a-b);
  let lo=40e3,hi=6*60e3,ref=null;
  if(past.length>=3){ ref=past[Math.floor(past.length/2)]; lo=ref*.55; hi=ref*1.8; }
  if(r.workN<3) return `<strong>計測していた戦闘が${r.workN}戦だけです。</strong>時給がぶれやすいので、時間は記録しないのがおすすめです。`;
  if(per>=lo&&per<=hi) return null;
  const usual=ref?`いつもは約${fmtDuration(ref)}`:`ふつうは1〜3分ほど`;
  return per<lo?`<strong>1戦あたり${fmtDuration(per)}と、とても短くなっています</strong>（${usual}）。計測を始めたあとで前の戦闘をまとめて入力したなどで、時給が高く出すぎている可能性があります。`
    :`<strong>1戦あたり${fmtDuration(per)}と、とても長くなっています</strong>（${usual}）。一時停止や計測終了の押し忘れで、時給が低く出すぎている可能性があります。`;
}
// リセットの取り消し（10秒間）
let undoSnap=null;
function showUndo(msg,snap){
  undoSnap=snap; undoMsg.textContent=msg; undoBar.classList.remove("hidden");
  clearTimeout(showUndo.timer); showUndo.timer=setTimeout(()=>{ undoBar.classList.add("hidden"); undoSnap=null; },10000);
}
function undoReset(){
  const s=undoSnap; undoBar.classList.add("hidden"); clearTimeout(showUndo.timer); undoSnap=null; if(!s) return;
  const m=state.modes[s.mode];
  if(m.drops.length){ showToast("新しい入力があるため元に戻せません"); return; }
  if(s.histId) removeHistory(s.histId);
  m.drops=s.drops; m.timing=s.timing; alignLaps(m);
  state.activeMode=s.mode; saveState(); render(); showToast("リセットを取り消しました");
}
function resetAll(){ resetRun(); }
function updatePrices(){ const m=currentMode(); m.prices.core=+corePrice.value||0; m.prices.fragment=+fragmentPrice.value||0; m.prices.cell=+cellPrice.value||0; saveState(); renderAnalysis(); }
function updateTarget(){ currentMode().targetProfit=Math.max(0,+targetProfit.value||0); saveState(); renderAnalysis(); }

function labelFor(type){ return type==="core"?"核":type==="wipe"?"全滅":`${type}個`; }
function flashInput(type){
  requestAnimationFrame(()=>{
    const el=document.getElementById("lastInput"), btn=document.getElementById(type==="core"?"btnCore":type==="wipe"?"btnWipe":`btn${type}`);
    el?.classList.add("flash"); btn?.classList.add("pressed");
    setTimeout(()=>{el?.classList.remove("flash");btn?.classList.remove("pressed")},260);
  });
}
function showToast(msg,ms=1800){ const t=document.getElementById("toast"); t.textContent=msg;t.classList.remove("hidden");clearTimeout(showToast.timer);showToast.timer=setTimeout(()=>t.classList.add("hidden"),ms); }

function render(){
  const m=currentMode(), c=counts();
  modeKisei.classList.toggle("active",state.activeMode==="kisei"); modeSenkisei.classList.toggle("active",state.activeMode==="senkisei");
  for(const tab of ["counter","analysis","history","settings"]){ document.getElementById(`${tab}View`).classList.toggle("hidden",state.activeTab!==tab); document.getElementById(`tab${tab[0].toUpperCase()+tab.slice(1)}`).classList.toggle("active",state.activeTab===tab); }
  count45.textContent=c["45"];count75.textContent=c["75"];countCore.textContent=c.core;countWipe.textContent=c.wipe;
  const rounds=startedBattles(m.drops), profit=Math.round(currentActualProfit(m));
  roundCount.textContent=rounds;
  currentProfit.textContent=`${profit>=0?"+":"−"}${yen.format(Math.abs(profit))} G`;
  currentProfit.classList.toggle("positive",profit>0);
  currentProfit.classList.toggle("negative",profit<0);
  const last=m.drops.at(-1), lap=m.timing.laps.at(-1); lastInput.textContent=last?`直前：${labelFor(last)} ✓${lap!=null?`　${fmtDuration(lap)}`:""}`:"直前：なし"; renderTiming();
  renderAnalysis(); renderSettings(); if(state.activeTab==="history") renderHistory();
}

function renderTiming(){
  const m=currentMode(),t=m.timing,now=Date.now();
  const mealMs=activeElapsed(t,now), paused=isPaused(t);
  battleTimer.textContent=paused?`一時停止中 ${fmtDuration(mealMs)}`:isMeasuring(t)?fmtDuration(mealMs):t.mealEnd?`終了 ${fmtDuration(mealMs)}`:"待機中";
  battleTimer.classList.toggle("paused",paused);
  if(typeof pauseBtn!=="undefined"){ pauseBtn.textContent=paused?"再開":"一時停止"; pauseBtn.classList.toggle("resume",paused); pauseBtn.disabled=!isMeasuring(t); }
  mealTime.textContent=mealMs!=null?fmtDuration(mealMs):"-";
  const ts=timedStats(m); avgBattleTime.textContent=(ts.n>0 && mealMs!=null)?fmtDuration(mealMs/ts.n):"-";
  const cottonVisible=state.activeMode==="senkisei";
  cottonBtn?.classList.toggle("hidden",!cottonVisible); cottonTimer?.classList.toggle("hidden",!cottonVisible); timerTools?.classList.toggle("no-cotton",!cottonVisible);
  if(cottonVisible){
    const lastCotton=t.cotton.length?t.cotton[t.cotton.length-1]:null;
    if(lastCotton==null){ cottonTimer.textContent=t.mealStart&&!t.mealEnd?"未使用":"-"; cottonTimer.className="cotton-timer"; }
    else {
      const elapsedFromStart=(t.mealEnd||now)-t.mealStart, since=Math.max(0,elapsedFromStart-lastCotton), remain=Math.max(0,15*60*1000-since);
      cottonTimer.textContent=remain>0?`残り ${fmtDuration(remain)}`:"効果切れ";
      cottonTimer.className=`cotton-timer ${remain<=0?"cotton-expired":remain<=3*60*1000?"cotton-warning":"cotton-active"}`;
    }
  }
  hourlyProfit.textContent=(mealMs&&mealMs>0&&ts.n>0)?`${ts.profit>=0?"+":"−"}${yen.format(Math.abs(Math.round(ts.profit*3600000/mealMs)))} G/h`:"-";
  const untimed=m.drops.length-ts.n, note=document.getElementById("timingNote");
  if(note){ const show=!!t.mealStart&&untimed>0; note.hidden=!show; if(show) note.textContent=ts.n?`時給と平均1戦時間は、計測していた${ts.n}戦分で計算しています（計測していない${untimed}戦は含みません。利益には全部入っています）。`:`計測を始めてからの戦闘がまだないため、時給は出していません（計測前の${untimed}戦は時間に含みません）。`; }
}
function renderSettings(){ const m=currentMode();corePrice.value=m.prices.core;fragmentPrice.value=m.prices.fragment;cellPrice.value=m.prices.cell;soundEnabled.checked=state.soundEnabled;saleBazaar.classList.toggle("active",m.saleMethod==="bazaar");saleMoomon.classList.toggle("active",m.saleMethod==="moomon"); }
function renderAnalysis(){
  const m=currentMode(), c=counts(), battles=battleRecords(m.drops), battleCount=battles.length;
  const fragments=c["45"]*45+c["75"]*75;
  mealRuns.textContent=`${m.mealRuns}餅`; targetProfit.value=m.targetProfit;
  const ep=calcExpectedProfit();
  document.getElementById("expectedProfit").textContent=`${ep>=0?"+":"−"}${yen.format(Math.abs(Math.round(ep)))} G`;
  breakEvenCell.textContent=`${yen.format(Math.floor(cellLimitForProfit(0)))} G`;
  targetCellLabel.textContent=`${yen.format(m.targetProfit)}G確保の細胞上限`;
  targetCellPrice.textContent=`${yen.format(Math.floor(cellLimitForProfit(m.targetProfit)))} G`;
  sampleCount.textContent=`${battleCount}戦`; actualBattleCount.textContent=`${battleCount}戦`;
  actualFragmentTotal.textContent=`${yen.format(fragments)}個`;
  actualFragments.textContent=battleCount?`${(fragments/battleCount).toFixed(1)}個/戦`:"-";
  actualCoreDrops.textContent=`${c.core}個`;
  const exchange=Math.floor(fragments/99), remainder=fragments%99;
  actualExchangeCores.textContent=`${exchange}個`;
  actualRemainder.textContent=`${remainder}個`;
  actualTotalCores.textContent=`${exchange+c.core}個`;
  chartCurrentCell.textContent=`${yen.format(m.prices.cell)} G`;
  chartTargetCell.textContent=`${yen.format(Math.floor(cellLimitForProfit(m.targetProfit)))} Gまで`;
  chartBreakEvenCell.textContent=`${yen.format(Math.floor(cellLimitForProfit(0)))} Gまで`;
  renderBattleLog();
  renderDropPieChart();
  if(state.activeTab==="analysis") drawPriceProfitChart();
  if(state.activeTab==="counter") drawRunProfitChart();
}
function renderBattleLog(){
  const mode=currentMode(), battles=battleRecords(mode.drops);
  logCount.textContent=`${battles.length}戦`;
  if(!battles.length){ battleLog.innerHTML='<div class="empty-log">まだ記録がありません</div>'; return; }
  let total=0;
  const rows=battles.map(b=>{ total+=battleProfit(b,mode); return {...b,total}; }).reverse();
  battleLog.innerHTML=rows.map(b=>{
    const cls=b.result==="core"?"result-core":b.result==="wipe"?"result-wipe":"";
    const result=labelFor(b.result); const lap=mode.timing.laps[b.number-1];
    const sign=b.total>=0?"+":"−";
    return `<div class="battle-log-row"><span>${b.number}</span><span class="${cls}">${result}</span><span>${sign}${yen.format(Math.abs(Math.round(b.total)))} G${lap!=null?` / ${fmtDuration(lap)}`:""}</span></div>`;
  }).join("");
}

// v7.33: グラフの色もスマホのライト/ダーク設定に合わせる
const LIGHT_MQ=window.matchMedia?matchMedia("(prefers-color-scheme: light)"):null;
function chartColors(){
  return LIGHT_MQ&&LIGHT_MQ.matches
    ?{bg:"#ffffff",grid:"#d8dee4",grid2:"#c4ccd4",muted:"#59636e",red:"#cf222e",warn:"#9a6700",blue:"#0969da",green:"#1a7f37",text:"#1f2328",zero:"#8c959f",empty:"#eef1f4",panel:"#ffffff",strong:"#1f2328",danger:"#cf222e",gold:"#bf8700",purple:"#8250df"}
    :{bg:"#0d1117",grid:"#30363d",grid2:"#484f58",muted:"#8b949e",red:"#f85149",warn:"#d29922",blue:"#58a6ff",green:"#3fb950",text:"#e6edf3",zero:"#6e7681",empty:"#21262d",panel:"#161b22",strong:"#f0f6fc",danger:"#ff7b72",gold:"#f2cc60",purple:"#a371f7"};
}
function renderDropPieChart(){
  const C=chartColors();
  const canvas=document.getElementById("dropPieChart"), legend=document.getElementById("dropPieLegend"), badge=document.getElementById("dropChartCount");
  if(!canvas || !legend || !badge) return;
  const c=counts(), total=currentMode().drops.length;
  badge.textContent=`${total}戦`;
  const items=[
    {key:"45",label:"45個",value:c["45"],color:C.blue},
    {key:"75",label:"75個",value:c["75"],color:C.purple},
    {key:"core",label:"核",value:c.core,color:C.gold},
    {key:"wipe",label:"全滅",value:c.wipe,color:C.danger}
  ];
  legend.innerHTML=items.map(x=>{
    const pct=total?x.value/total*100:0;
    return `<div class="drop-legend-row"><span class="drop-legend-dot" style="background:${x.color}"></span><span class="drop-legend-name">${x.label}</span><strong>${x.value}回</strong><span>${pct.toFixed(1)}%</span></div>`;
  }).join("");

  const cssSize=Math.min(300,Math.max(220,canvas.parentElement?.clientWidth||260));
  const dpr=Math.max(1,Math.min(3,window.devicePixelRatio||1));
  canvas.style.width=`${cssSize}px`; canvas.style.height=`${cssSize}px`;
  canvas.width=Math.round(cssSize*dpr); canvas.height=Math.round(cssSize*dpr);
  const ctx=canvas.getContext("2d"); ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,cssSize,cssSize);
  const cx=cssSize/2,cy=cssSize/2,r=cssSize*.39,inner=r*.57;
  if(!total){
    ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.arc(cx,cy,inner,0,Math.PI*2,true);
    ctx.fillStyle=C.empty;ctx.fill("evenodd");
  }else{
    let start=-Math.PI/2;
    items.forEach(x=>{
      if(!x.value) return;
      const end=start+Math.PI*2*x.value/total;
      ctx.beginPath();ctx.moveTo(cx,cy);ctx.arc(cx,cy,r,start,end);ctx.closePath();ctx.fillStyle=x.color;ctx.fill();
      start=end;
    });
    ctx.beginPath();ctx.arc(cx,cy,inner,0,Math.PI*2);ctx.fillStyle=C.panel;ctx.fill();
  }
  ctx.textAlign="center";ctx.textBaseline="middle";
  ctx.fillStyle=C.strong;ctx.font="800 28px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";
  ctx.fillText(`${total}`,cx,cy-7);
  ctx.fillStyle=C.muted;ctx.font="600 12px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";
  ctx.fillText("戦闘",cx,cy+18);
}

function drawPriceProfitChart(){
  const C=chartColors();
  const canvas=priceProfitChart, mode=currentMode();
  const W=720,H=460,L=78,R=28,T=34,B=82,ctx=prepareCanvas(canvas,W,H);
  ctx.clearRect(0,0,W,H);ctx.fillStyle=C.bg;ctx.fillRect(0,0,W,H);
  const breakEven=cellLimitForProfit(0), current=mode.prices.cell, targetCell=cellLimitForProfit(mode.targetProfit);
  // 輝晶核（ドグ）は重要な3価格が近接しやすいため、その範囲を自動ズームする。
  let xMin=0, xMax;
  if(state.activeMode==="kisei"){
    const keyPrices=[current,targetCell,breakEven].filter(Number.isFinite);
    const lo=Math.min(...keyPrices), hi=Math.max(...keyPrices);
    const span=Math.max(hi-lo,10000);
    const margin=Math.max(10000,span*.55);
    xMin=Math.max(0,Math.floor((lo-margin)/10000)*10000);
    xMax=Math.ceil((hi+margin)/10000)*10000;
    if(xMax-xMin<40000){
      const mid=(lo+hi)/2; xMin=Math.max(0,Math.floor((mid-20000)/10000)*10000); xMax=xMin+40000;
    }
  }else{
    xMax=Math.max(10000,Math.ceil(Math.max(current*1.35,breakEven*1.2)/10000)*10000);
  }
  const pts=[];for(let i=0;i<=80;i++){const x=xMin+(xMax-xMin)*i/80;pts.push([x,calcExpectedProfit(x)]);}
  const ys=pts.map(p=>p[1]).concat([0,mode.targetProfit]);let yMin=Math.min(...ys),yMax=Math.max(...ys);const pad=Math.max((yMax-yMin)*.12,100000);yMin-=pad;yMax+=pad;
  const sx=x=>L+(x-xMin)/(xMax-xMin)*(W-L-R), sy=y=>T+(yMax-y)/(yMax-yMin)*(H-T-B);
  ctx.font="400 16px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.lineWidth=1;ctx.strokeStyle=C.grid;ctx.fillStyle=C.muted;
  for(let i=0;i<=4;i++){const y=yMin+(yMax-yMin)*i/4,py=sy(y);ctx.beginPath();ctx.moveTo(L,py);ctx.lineTo(W-R,py);ctx.stroke();ctx.textAlign="right";ctx.fillText(`${Math.round(y/10000)}`,L-10,py+7);}
  // 細胞価格は1万G刻みの補助グリッドで位置を読めるようにする。通常の数値ラベルは表示しない。
  ctx.save();ctx.strokeStyle=C.grid2;ctx.lineWidth=1.35;
  const xSpan=xMax-xMin, xGridStep=xSpan<=60000?10000:xSpan<=120000?20000:40000;
  for(let x=Math.ceil(xMin/xGridStep)*xGridStep;x<=xMax;x+=xGridStep){const px=sx(x);ctx.beginPath();ctx.moveTo(px,T);ctx.lineTo(px,H-B);ctx.stroke();}
  ctx.restore();
  // 横軸の端点だけ通常目盛りとして表示する（単位は軸ラベル側）。
  ctx.fillStyle=C.muted;ctx.font="400 16px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";
  ctx.textAlign="center";ctx.fillText(Number((xMin/10000).toFixed(0)).toString(),sx(xMin),H-B+28);ctx.fillText(Number((xMax/10000).toFixed(0)).toString(),sx(xMax),H-B+28);
  const drawHLine=(value,color,dash=[],xEnd=W-R)=>{if(value<yMin||value>yMax)return;ctx.save();ctx.strokeStyle=color;ctx.setLineDash(dash);ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(L,sy(value));ctx.lineTo(xEnd,sy(value));ctx.stroke();ctx.restore();};
  // Horizontal threshold guides stop at their own price intersections.
  if(Number.isFinite(breakEven)&&breakEven>=xMin&&breakEven<=xMax) drawHLine(0,C.red,[8,6],sx(breakEven));
  if(Number.isFinite(targetCell)&&targetCell>=xMin&&targetCell<=xMax) drawHLine(mode.targetProfit,C.warn,[8,6],sx(targetCell));
  // 利益軸の補助値。軸目盛りと重ならないようプロット領域の内側に置く。
  if(yMin<=0&&yMax>=0){
    ctx.fillStyle=C.red;ctx.font="600 16px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign="left";
    ctx.fillText("0",L+8,sy(0)+20);
  }
  if(mode.targetProfit>=yMin&&mode.targetProfit<=yMax){
    const targetLabel=Number((mode.targetProfit/10000).toFixed(2)).toString();
    ctx.fillStyle=C.warn;ctx.font="600 16px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign="left";
    ctx.fillText(targetLabel,L+8,sy(mode.targetProfit)-10);
  }
  // 重要価格ラベルは原則同じ高さ。実際の文字幅が衝突する場合だけ段違いにする。
  const importantPrices=[current,targetCell,breakEven].filter(v=>Number.isFinite(v)&&v>=xMin&&v<=xMax).sort((a,b)=>a-b);
  const labelText=v=>Number((v/10000).toFixed(2)).toString();
  const labelRow=new Map();
  ctx.save();
  ctx.font='600 16px system-ui,-apple-system,BlinkMacSystemFont,"Yu Gothic",sans-serif';
  let placed=[];
  importantPrices.forEach(v=>{
    const x=sx(v), half=ctx.measureText(labelText(v)).width/2;
    let row=0;
    while(placed.some(p=>p.row===row && Math.abs(x-p.x)<half+p.half+10)) row++;
    labelRow.set(v,row);
    placed.push({x,half,row});
  });
  ctx.restore();
  const priceLabelY=v=>H-B+28+(labelRow.get(v)||0)*22;
  if(Number.isFinite(targetCell)&&targetCell>=xMin&&targetCell<=xMax&&mode.targetProfit>=yMin&&mode.targetProfit<=yMax){
    const tx=sx(targetCell), ty=sy(mode.targetProfit);
    ctx.save();ctx.strokeStyle=C.warn;ctx.lineWidth=2;ctx.setLineDash([6,6]);ctx.beginPath();ctx.moveTo(tx,ty);ctx.lineTo(tx,H-B);ctx.stroke();ctx.restore();
    ctx.fillStyle=C.warn;ctx.font="600 16px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign="center";
    ctx.fillText(Number((targetCell/10000).toFixed(2)).toString(),tx,priceLabelY(targetCell));
  }
  // 黒字限界（利益0）から価格軸へ赤い縦破線と価格ラベル。
  if(Number.isFinite(breakEven)&&breakEven>=xMin&&breakEven<=xMax&&yMin<=0&&yMax>=0){
    const bx=sx(breakEven), by=sy(0);
    ctx.save();ctx.strokeStyle=C.red;ctx.lineWidth=2;ctx.setLineDash([6,6]);ctx.beginPath();ctx.moveTo(bx,by);ctx.lineTo(bx,H-B);ctx.stroke();ctx.restore();
    ctx.fillStyle=C.red;ctx.font="600 16px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign="center";
    ctx.fillText(Number((breakEven/10000).toFixed(2)).toString(),bx,priceLabelY(breakEven));
  }
  ctx.strokeStyle=C.blue;ctx.lineWidth=5;ctx.lineJoin="round";ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(sx(x),sy(y)):ctx.moveTo(sx(x),sy(y)));ctx.stroke();
  if(current>=xMin&&current<=xMax){
    const cx=sx(current), currentExpected=calcExpectedProfit(current), cy=sy(currentExpected);
    // Current price: vertical guide plus horizontal guide from the y-axis to the blue point.
    ctx.save();ctx.strokeStyle=C.green;ctx.lineWidth=2;ctx.setLineDash([5,5]);
    if(currentExpected>=yMin&&currentExpected<=yMax){
      // Current price guide is an L shape from the blue point: left to y-axis and down to x-axis.
      ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(cx,H-B);ctx.stroke();
      ctx.beginPath();ctx.moveTo(L,cy);ctx.lineTo(cx,cy);ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle=C.green;ctx.font="600 16px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign="center";
    ctx.fillText(Number((current/10000).toFixed(2)).toString(),cx,priceLabelY(current));
  }
  ctx.fillStyle=C.text;ctx.font="600 22px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign="left";ctx.fillText(`${mode.label} / ${mode.mealRuns}餅`,L,T-8);
  ctx.fillStyle=C.muted;ctx.font="400 18px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign="center";ctx.fillText("細胞価格（万G）",(L+W-R)/2,H-8);ctx.save();ctx.translate(20,(T+H-B)/2);ctx.rotate(-Math.PI/2);ctx.fillText("期待利益（万G）",0,0);ctx.restore();
  // 破線の意味と価格は上部カードで示す。グラフ内は現在価格での期待利益だけを強調する。
  if(current>=xMin&&current<=xMax){
    const currentExpected=calcExpectedProfit(current);
    const px=sx(current), py=sy(currentExpected);
    ctx.fillStyle=C.blue;ctx.beginPath();ctx.arc(px,py,7,0,Math.PI*2);ctx.fill();
    ctx.font="600 16px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign=px>W*0.62?"right":"left";ctx.fillStyle=C.text;
    const tx=px>W*0.62?px-12:px+12;
    const ty=Math.max(T+22,Math.min(H-B-12,py-12));
    ctx.fillText(`期待利益 ${currentExpected>=0?"+":"−"}${yen.format(Math.abs(Math.round(currentExpected)))}G`,tx,ty);
  }
  ctx.fillStyle=C.blue;ctx.font="400 15px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign="right";ctx.fillText(`核 ${yen.format(mode.prices.core)}G`,W-R,T+18);
}
function expectedProfitPerBattle(mode=currentMode()){
  const m=expectedModel();
  const cores=(m.fragmentsPerResult/m.exchangeRate)+m.corePerResult;
  return cores*mode.prices.core*feeRate(mode)-(m.cellsPerMochi/m.resultsPerMochi)*mode.prices.cell;
}
function prepareCanvas(canvas,logicalW,logicalH){
  const dpr=Math.max(1,window.devicePixelRatio||1);
  const pw=Math.round(logicalW*dpr), ph=Math.round(logicalH*dpr);
  if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
  const ctx=canvas.getContext("2d"); ctx.setTransform(dpr,0,0,dpr,0,0);
  return ctx;
}
function drawRunProfitChart(){
  const C=chartColors();
  const canvas=runProfitChart,mode=currentMode();
  const W=720,H=400,L=78,R=28,T=34,B=58,ctx=prepareCanvas(canvas,W,H);
  ctx.clearRect(0,0,W,H);ctx.fillStyle=C.bg;ctx.fillRect(0,0,W,H);
  const battles=battleRecords(mode.drops); let total=0;
  const actual=[[0,0]]; battles.forEach((b,i)=>{total+=battleProfit(b,mode);actual.push([i+1,total]);});
  const n=Math.max(1,battles.length), epb=expectedProfitPerBattle(mode);
  const expected=Array.from({length:n+1},(_,i)=>[i,epb*i]);
  const vals=actual.concat(expected).map(p=>p[1]).concat([0]); let yMin=Math.min(...vals),yMax=Math.max(...vals);
  const pad=Math.max((yMax-yMin)*.15,100000);yMin-=pad;yMax+=pad;
  const sy=y=>T+(yMax-y)/(yMax-yMin)*(H-T-B);
  ctx.font="400 18px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.strokeStyle=C.grid;ctx.fillStyle=C.muted;ctx.lineWidth=1;
  for(let i=0;i<=4;i++){const y=yMin+(yMax-yMin)*i/4,py=sy(y);ctx.beginPath();ctx.moveTo(L,py);ctx.lineTo(W-R,py);ctx.stroke();ctx.textAlign="right";ctx.fillText(`${Math.round(y/10000)}万`,L-9,py+6);}
  // 戦闘数は意味のある4戦刻みで固定（0,4,8,12...）。末尾が4の倍数でなくても軸範囲は次の4戦まで確保する。
  const xAxisMax=Math.max(4,Math.ceil(n/4)*4);
  const sx=x=>L+x/xAxisMax*(W-L-R);
  for(let x=0;x<=xAxisMax;x+=4){const px=sx(x);ctx.beginPath();ctx.moveTo(px,T);ctx.lineTo(px,H-B);ctx.stroke();ctx.textAlign="center";ctx.fillText(x,px,H-B+27);}
  if(yMin<=0&&yMax>=0){ctx.strokeStyle=C.zero;ctx.setLineDash([5,5]);ctx.beginPath();ctx.moveTo(L,sy(0));ctx.lineTo(W-R,sy(0));ctx.stroke();ctx.setLineDash([]);}
  ctx.strokeStyle=C.muted;ctx.lineWidth=3;ctx.setLineDash([9,7]);ctx.beginPath();expected.forEach(([x,y],i)=>i?ctx.lineTo(sx(x),sy(y)):ctx.moveTo(sx(x),sy(y)));ctx.stroke();ctx.setLineDash([]);
  if(battles.length){ctx.strokeStyle=C.blue;ctx.lineWidth=5;ctx.lineJoin="round";ctx.beginPath();actual.forEach(([x,y],i)=>i?ctx.lineTo(sx(x),sy(y)):ctx.moveTo(sx(x),sy(y)));ctx.stroke();}
  // 最新実利益から利益軸へ青い水平破線。交点には万円単位の数字だけを表示。
  if(battles.length){
    const [lastX,lastY]=actual[actual.length-1],px=sx(lastX),py=sy(lastY);
    ctx.save();ctx.strokeStyle=C.blue;ctx.lineWidth=1.5;ctx.setLineDash([5,5]);ctx.beginPath();ctx.moveTo(L,py);ctx.lineTo(px,py);ctx.stroke();ctx.restore();
    ctx.fillStyle=C.blue;ctx.font="600 15px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign="left";
    ctx.fillText(Number((lastY/10000).toFixed(2)).toString(),L+7,Math.max(T+16,Math.min(H-B-8,py-8)));
  }
  ctx.font="400 15px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign="right";ctx.fillStyle=C.blue;ctx.fillText("実利益",W-R,T+16);ctx.fillStyle=C.muted;ctx.fillText("期待値（破線）",W-R,T+36);
  ctx.fillStyle=C.muted;ctx.font="400 17px system-ui,-apple-system,BlinkMacSystemFont,\"Yu Gothic\",sans-serif";ctx.textAlign="center";ctx.fillText("戦闘数",(L+W-R)/2,H-9);
}


async function shareProfitChart(){
  drawPriceProfitChart();
  const canvas=priceProfitChart, mode=currentMode();
  const blob=await new Promise(r=>canvas.toBlob(r,"image/png")); if(!blob) return;
  const short=state.activeMode==="senkisei"?"閃核":"輝核", coreMan=Number((mode.prices.core/10000).toFixed(2)), cellMan=Number((mode.prices.cell/10000).toFixed(2));
  const file=new File([blob],`${short}_${coreMan}万_細胞${cellMan}万.png`,{type:"image/png"});
  const text=`${mode.label} ${mode.mealRuns}餅 / 核 ${yen.format(mode.prices.core)}G / ${yen.format(mode.targetProfit)}G確保の細胞上限 ${yen.format(Math.floor(cellLimitForProfit(mode.targetProfit)))}G`;
  try{ if(navigator.share && (!navigator.canShare || navigator.canShare({files:[file]}))){await navigator.share({title:"培養利益計算",text,files:[file]});return;} }catch(e){if(e.name==="AbortError")return;}
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);showToast("グラフ画像を保存しました");
}
function openTerms(){termsModal.classList.remove("hidden")}function closeTerms(){termsModal.classList.add("hidden")}

corePrice.addEventListener("input",updatePrices);fragmentPrice.addEventListener("input",updatePrices);cellPrice.addEventListener("input",updatePrices);targetProfit.addEventListener("input",updateTarget);
window.addEventListener("click",e=>{if(e.target===termsModal)closeTerms();if(e.target===resetModal)closeReset();if(e.target===histEditModal)closeHistEdit()});document.addEventListener("keydown",e=>{if(e.key==="Escape"){closeTerms();closeReset();closeHistEdit()}});
if("serviceWorker" in navigator) window.addEventListener("load",()=>navigator.serviceWorker.register("./service-worker.js"));
// ---------- v7.37: 飯の履歴（月別の稼ぎ） ----------
// 履歴は周回データとは別のキーに、リセット時に1飯1件だけ保存する（周回中の入力は重くならない）。
const HISTORY_KEY="dqx-profit-history-v1";
const MODE_SHORT={kisei:"輝晶核",senkisei:"閃輝晶核"};
let historyCache=null;
const hist={year:new Date().getFullYear(),month:new Date().getMonth(),filter:"all"};
function loadHistory(){
  if(historyCache) return historyCache;
  try{ const a=JSON.parse(localStorage.getItem(HISTORY_KEY)||"[]"); historyCache=Array.isArray(a)?a.filter(r=>r&&typeof r.at==="number"&&typeof r.profit==="number"):[]; }catch(e){ historyCache=[]; }
  return historyCache;
}
function writeHistory(list){
  try{ localStorage.setItem(HISTORY_KEY,JSON.stringify(list)); historyCache=list; return true; }
  catch(e){ showToast("履歴を保存できませんでした（端末の容量不足の可能性）"); return false; }
}
function addHistory(rec){ return writeHistory(loadHistory().concat([rec])); }
// v7.39: 削除した記録のIDと日時。同期したときに相手の端末でも消し、復活させないために使う
const DELETED_KEY="dqx-profit-history-deleted-v1";
function loadDeleted(){ try{ const o=JSON.parse(localStorage.getItem(DELETED_KEY)||"{}"); return o&&typeof o==="object"&&!Array.isArray(o)?o:{}; }catch(e){ return {}; } }
function writeDeleted(o){ try{ localStorage.setItem(DELETED_KEY,JSON.stringify(o)); }catch(e){} }
function removeHistory(id){ const del=loadDeleted(); del[id]=Date.now(); writeDeleted(del); return writeHistory(loadHistory().filter(x=>x.id!==id)); }
function recUpdated(r){ return r.up||r.at; }
// 2台分の履歴を合わせる。同じ記録は新しく修正された方、削除された記録はどちらでも削除。何度・どちら向きに行っても同じ結果になる。
function mergeHistory(remoteList,remoteDel){
  const local=loadHistory(), del={...loadDeleted()};
  for(const[id,t]of Object.entries(remoteDel||{})) if(typeof t==="number") del[id]=Math.max(del[id]||0,t);
  const map=new Map(local.map(r=>[r.id,r]));
  let added=0,updated=0;
  for(const r of remoteList||[]){
    if(!r||typeof r.id!=="string"||typeof r.at!=="number"||typeof r.profit!=="number"||del[r.id]) continue;
    const cur=map.get(r.id);
    if(!cur){ map.set(r.id,r); added++; }
    else if(recUpdated(r)>recUpdated(cur)){ map.set(r.id,r); updated++; }
  }
  let removed=0; for(const id of [...map.keys()]) if(del[id]){ map.delete(id); removed++; }
  const remoteIds=new Set((remoteList||[]).map(r=>r&&r.id));
  const theyLack=[...map.values()].filter(r=>!remoteIds.has(r.id)||recUpdated(r)>recUpdated((remoteList||[]).find(x=>x&&x.id===r.id)||{at:0})).length
    +Object.keys(loadDeleted()).filter(id=>!(remoteDel||{})[id]).length;
  const list=[...map.values()].sort((a,b)=>a.at-b.at);
  if(!writeHistory(list)) return null;
  writeDeleted(del);
  return {added,updated,removed,theyLack,total:list.length};
}
function summarizeRun(modeKey){
  const m=state.modes[modeKey], c=counts(m.drops), now=Date.now();
  const ts=timedStats(m), w=m.timing.mealStart?activeElapsed(m.timing,now):null, work=ts.n>0&&w>0?Math.round(w):null;
  return {id:now.toString(36)+"-"+Math.random().toString(36).slice(2,7),at:now,mode:modeKey,n:m.drops.length,
    c45:c["45"],c75:c["75"],core:c.core,wipe:c.wipe,profit:Math.round(currentActualProfit(m)),
    work,workN:work?ts.n:0,workProfit:work?Math.round(ts.profit):null,pc:m.prices.core,pl:m.prices.cell,sale:m.saleMethod,meals:m.mealRuns};
}
function signedG(v){ return `${v>0?"+":v<0?"−":""}${yen.format(Math.abs(Math.round(v)))} G`; }
function fmtLong(ms){ if(!ms) return "-"; const min=Math.round(ms/60000),h=Math.floor(min/60),m=min%60; return h?`${h}時間${m}分`:`${m}分`; }
function monthKey(t){ const d=new Date(t); return d.getFullYear()*12+d.getMonth(); }
function shiftHistMonth(d){ let k=hist.year*12+hist.month+d; hist.year=Math.floor(k/12); hist.month=k%12; renderHistory(); }
function setHistFilter(f){ hist.filter=f; renderHistory(); }
function deleteHistory(id){
  const list=loadHistory(), r=list.find(x=>x.id===id); if(!r) return;
  const d=new Date(r.at);
  if(!confirm(`${d.getMonth()+1}/${d.getDate()} ${MODE_SHORT[r.mode]||""} ${r.n}戦（${signedG(r.profit)}）の記録を削除しますか？\nこの操作は取り消せません。`)) return;
  if(removeHistory(id)){ showToast("記録を削除しました"); renderHistory(); }
}
function sumRecs(rs){
  return rs.reduce((s,r)=>{ s.profit+=r.profit; s.n+=r.n; s.meshi++; if(r.profit<0)s.loss++; if(r.work){s.work+=r.work;s.workProfit+=(r.workProfit??r.profit);}
    s.frag+=r.c45*45+r.c75*75; s.core+=r.core; return s; },{profit:0,n:0,meshi:0,loss:0,work:0,workProfit:0,frag:0,core:0});
}
function renderHistory(){
  if(!document.getElementById("historyView")) return;
  const all=loadHistory().filter(r=>hist.filter==="all"||r.mode===hist.filter);
  const key=hist.year*12+hist.month, now=new Date(), nowKey=now.getFullYear()*12+now.getMonth();
  const recs=all.filter(r=>monthKey(r.at)===key).sort((a,b)=>b.at-a.at);
  const s=sumRecs(recs), tot=sumRecs(all);
  histMonth.textContent=`${hist.year}年${hist.month+1}月`;
  for(const[f,id]of[["all","hfAll"],["kisei","hfKisei"],["senkisei","hfSenkisei"]]) document.getElementById(id).classList.toggle("active",hist.filter===f);
  histTotal.textContent=signedG(s.profit); histTotal.className=s.profit>0?"hist-pos":s.profit<0?"hist-neg":"";
  const cores=s.core+s.frag/99;
  histStats.innerHTML=[
    ["飯の数",`${s.meshi}飯`],["戦闘数",`${yen.format(s.n)}戦`],
    ["1飯の平均",s.meshi?signedG(s.profit/s.meshi):"-"],["赤字の飯",s.meshi?`${s.loss}飯（${Math.round(s.loss/s.meshi*100)}%）`:"-"],
    ["作業時間",s.work?fmtLong(s.work):"-"],["平均時給",s.work?`${signedG(s.workProfit*3600000/s.work)}/h`:"-"],
    ["獲得核（換算）",s.meshi?`${cores.toFixed(1)}個`:"-"],["核ドロップ",`${s.core}個`]
  ].map(([a,b])=>`<div><span>${a}</span><strong>${b}</strong></div>`).join("");
  histAll.innerHTML=tot.meshi?`全期間の累計　<strong>${signedG(tot.profit)}</strong>（${tot.meshi}飯・${yen.format(tot.n)}戦）`:"まだ履歴がありません";
  // 月別（データのある月、新しい順に最大12か月）
  const byMonth=new Map(); for(const r of all){ const k=monthKey(r.at); byMonth.set(k,(byMonth.get(k)||0)+r.profit); }
  const months=[...byMonth.entries()].sort((a,b)=>b[0]-a[0]).slice(0,12), mx=Math.max(1,...months.map(x=>Math.abs(x[1])));
  histMonths.innerHTML=months.length?months.map(([k,v])=>`<button type="button" class="hist-month-row${k===key?" current":""}" onclick="hist.year=${Math.floor(k/12)};hist.month=${k%12};renderHistory()"><span>${Math.floor(k/12)}年${k%12+1}月</span><span class="bar"><i class="${v<0?"neg":""}" style="width:${Math.max(2,Math.abs(v)/mx*100).toFixed(1)}%"></i></span><b class="${v>0?"hist-pos":v<0?"hist-neg":""}">${signedG(v)}</b></button>`).join(""):'<div class="hist-empty">まだ履歴がありません</div>';
  histCount.textContent=`${recs.length}飯`;
  histList.innerHTML=recs.length?recs.map(r=>{ const d=new Date(r.at), hh=String(d.getHours()).padStart(2,"0"), mm=String(d.getMinutes()).padStart(2,"0");
    const sid=String(r.id).replace(/[^\w-]/g,"");
    return `<div class="hist-row"><button type="button" class="main when" onclick="openHistEdit('${sid}')">${d.getMonth()+1}/${d.getDate()} ${hh}:${mm}　${MODE_SHORT[r.mode]||""}${r.ed?'<span class="edited">修正済み</span>':""}<span class="sub">${r.n}戦（45:${r.c45} / 75:${r.c75} / 核:${r.core}${r.wipe?` / 全滅:${r.wipe}`:""}）${r.work?`・${fmtLong(r.work)}`:""}</span></button><span class="amt ${r.profit>0?"hist-pos":r.profit<0?"hist-neg":""}">${signedG(r.profit)}</span><button type="button" class="del" aria-label="この記録を削除" onclick="deleteHistory('${sid}')">×</button></div>`; }).join("")
    :`<div class="hist-empty">${key>nowKey?"この月はまだ来ていません":"この月の記録はありません"}</div>`;
}

// ---------- v7.38: 履歴の修正 ----------
// 利益は保存時の価格（核・細胞・売り方）で計算し直す。計算式は battleProfit と同じ。
function profitFromCounts(c45,c75,core,wipe,r){
  const m=expectedModel(), fee=r.sale==="moomon"?1:.95;
  return (core+(c45*45+c75*75)/m.exchangeRate)*r.pc*fee-(c45+c75+core+wipe)*(m.cellsPerMochi/m.resultsPerMochi)*r.pl;
}
let editId=null;
function editValues(){
  const v=x=>Math.max(0,Math.floor(+x.value||0));
  const w=edWork.value.trim()===""?null:Math.round(+edWork.value*60000);
  return {c45:v(edC45),c75:v(edC75),core:v(edCore),wipe:v(edWipe),work:w&&w>0?w:null};
}
function openHistEdit(id){
  const r=loadHistory().find(x=>x.id===id); if(!r) return; editId=id;
  const d=new Date(r.at);
  histEditWhen.textContent=`${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}　${MODE_SHORT[r.mode]||""}　（核 ${yen.format(r.pc)} G / 細胞 ${yen.format(r.pl)} G / ${r.sale==="moomon"?"モーモン":"バザー"}で計算）`;
  edC45.value=r.c45; edC75.value=r.c75; edCore.value=r.core; edWipe.value=r.wipe;
  edWork.value=r.work?Math.round(r.work/60000):"";
  previewHistEdit(); histEditModal.classList.remove("hidden");
}
function closeHistEdit(){ histEditModal.classList.add("hidden"); editId=null; }
function editedRecord(){
  const r=loadHistory().find(x=>x.id===editId); if(!r) return null;
  const e=editValues(), n=e.c45+e.c75+e.core+e.wipe, profit=Math.round(profitFromCounts(e.c45,e.c75,e.core,e.wipe,r));
  const out={...r,c45:e.c45,c75:e.c75,core:e.core,wipe:e.wipe,n,profit,work:e.work,ed:true,up:Date.now()};
  const wasPartial=r.work&&r.workN!=null&&r.workN<r.n;
  const sameTime=e.work&&r.work&&Math.abs(e.work-r.work)<60000;
  if(!e.work){ out.workN=0; out.workProfit=null; }
  else if(wasPartial&&sameTime){ out.workN=Math.min(r.workN,n); out.workProfit=r.workProfit; }   // 途中から計測した飯：時給は計測した分のまま
  else { if(!sameTime) out.work=e.work; out.workN=n; out.workProfit=profit; }  // 時間を入れ直した＝飯全体の時間として扱う
  if(sameTime) out.work=r.work;
  return {before:r,after:out,partial:wasPartial&&sameTime};
}
function previewHistEdit(){
  const x=editedRecord(); if(!x) return; const a=x.after;
  histEditPreview.innerHTML=a.n?`${a.n}戦　利益 <strong class="${a.profit>0?"hist-pos":a.profit<0?"hist-neg":""}">${signedG(a.profit)}</strong>${a.profit!==x.before.profit?`（修正前 ${signedG(x.before.profit)}）`:""}<br>${a.work?`時給 ${signedG(a.workProfit*3600000/a.work)}/h${x.partial?`（計測していた${a.workN}戦分）<br><small>途中から計測した飯なので、時給は計測していた分のまま変わりません。作業時間を入れ直すと、飯全体の時間として計算し直します。</small>`:""}`:"時間なし（時給の計算に入りません）"}`
    :"戦闘数が0になっています。記録を消す場合は「この記録を削除」を押してください。";
}
function saveHistEdit(){
  const x=editedRecord(); if(!x) return closeHistEdit();
  if(!x.after.n){ showToast("戦闘数が0です"); return; }
  if(writeHistory(loadHistory().map(r=>r.id===editId?x.after:r))){ showToast("記録を修正しました"); closeHistEdit(); renderHistory(); }
}
function deleteHistFromEdit(){ const id=editId; closeHistEdit(); deleteHistory(id); }

// ---------- v7.37: 保存の保護（persist）とホーム画面への案内 ----------
async function requestPersist(){
  try{ if(!navigator.storage||!navigator.storage.persist) return null; if(await navigator.storage.persisted()) return true; return await navigator.storage.persist(); }catch(e){ return null; }
}
async function renderStorageStatus(){
  const el=document.getElementById("storageStatus"); if(!el) return;
  let p=null; try{ if(navigator.storage&&navigator.storage.persisted) p=await navigator.storage.persisted(); }catch(e){}
  el.textContent=p===true?"✓ この端末では、記録が自動で消されないよう保護されています。念のため、ときどきバックアップも取っておくと安心です。"
    :p===false?"この端末では、記録の保護がまだ許可されていません。ホーム画面に追加して使うと許可されやすくなります。念のためバックアップを取っておきましょう。"
    :"このブラウザは記録の保護に対応していません。ときどきバックアップを取っておきましょう。";
}
const HINT_KEY="dqx-profit-install-hint";
function isStandalone(){ return (window.matchMedia&&matchMedia("(display-mode: standalone)").matches)||navigator.standalone===true; }
function initInstallHint(){
  const el=document.getElementById("installHint"); if(!el) return;
  const ua=navigator.userAgent, android=/Android/.test(ua), ios=!android&&(/iPhone|iPad|iPod/.test(ua)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1));
  let dismissed=0; try{ dismissed=+localStorage.getItem(HINT_KEY)||0; }catch(e){}
  if(isStandalone()||!(ios||android)||Date.now()-dismissed<14*864e5){ el.hidden=true; return; }
  el.querySelector(".hint-how").textContent=ios?"画面下の共有ボタン（四角に上向きの矢印）→「ホーム画面に追加」":"右上のメニュー（︙）→「ホーム画面に追加」または「アプリをインストール」";
  el.hidden=false;
}
function dismissInstallHint(){ try{ localStorage.setItem(HINT_KEY,String(Date.now())); }catch(e){} installHint.hidden=true; }

// ---------- v7.37: バックアップと復元 ----------
const BACKUP_PREFIX="DQXPROFIT1:";
function toB64(str){ const b=new TextEncoder().encode(str); let s=""; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s); }
function fromB64(b64){ const s=atob(b64), b=new Uint8Array(s.length); for(let i=0;i<s.length;i++) b[i]=s.charCodeAt(i); return new TextDecoder().decode(b); }
function buildBackup(){
  saveState();
  let akaji=null; try{ akaji=JSON.parse(localStorage.getItem("akaji-explainer-v1")||"null"); }catch(e){}
  return BACKUP_PREFIX+toB64(JSON.stringify({app:"dqx-profit",v:1,at:Date.now(),state:JSON.parse(localStorage.getItem(STORAGE_KEY)||"null"),history:loadHistory(),deleted:loadDeleted(),akaji}));
}
function backupFileName(){ const d=new Date(); return `dqx-profit-backup-${d.getFullYear()}${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}.txt`; }
async function copyBackup(){
  const text=buildBackup();
  try{ await navigator.clipboard.writeText(text); showToast(`コピーしました（履歴${loadHistory().length}件）。Discordのメモなどに貼って保管してください`); }
  catch(e){ backupText.value=text; backupText.focus(); backupText.select(); showToast("自動でコピーできませんでした。欄の文字を長押しでコピーしてください"); }
  requestPersist().then(renderStorageStatus);
}
async function saveBackupFile(){
  const text=buildBackup(), file=new File([text],backupFileName(),{type:"text/plain"});
  try{ if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){ await navigator.share({files:[file],title:"培養利益計算のバックアップ"}); return; } }catch(e){ if(e.name==="AbortError") return; }
  const a=document.createElement("a"); a.href=URL.createObjectURL(file); a.download=file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  showToast("バックアップファイルを保存しました");
}
function parseBackup(text){
  // v7.41: 貼り付け時にキーボードやアプリが先頭の「DQXPROFIT1:」を小文字・全角に変えても読めるように、
  // 先頭の目印は使わず、本体（eyJ で始まる部分）を探して読む。
  const t=String(text||"").normalize("NFKC").replace(/\s+/g,"");
  const i=t.indexOf("eyJ"), body=i<0?"":(t.slice(i).match(/^[A-Za-z0-9+/=]+/)||[""])[0];
  if(!body) throw new Error("このアプリでコピーした文字ではないようです。もう一度コピーし直して貼り付けてください");
  let o; try{ o=JSON.parse(fromB64(body)); }catch(e){ throw new Error("貼り付けた文字が途中で切れているか、壊れています。もう一度コピーし直してください"); }
  if(!o||o.app!=="dqx-profit"||!Array.isArray(o.history)) throw new Error("このアプリのバックアップではないようです");
  return o;
}
function applyBackup(o){
  const d=new Date(o.at||0);
  if(!confirm(`${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()} に作ったバックアップを読み込みます。\n\n・飯の履歴：バックアップの${o.history.length}件と、今ある履歴を合わせます（今ある履歴は消えません）\n・設定と今の周回記録：バックアップの内容に置き換わります\n\n※2台の履歴をそろえたいだけなら「別の端末と同期」を使ってください（設定は置き換わりません）。\n\nよろしいですか？`)) return;
  const res=mergeHistory(o.history,o.deleted); if(!res) return; const add={length:res.added};
  try{
    if(o.state) localStorage.setItem(STORAGE_KEY,JSON.stringify(o.state));
    if(o.akaji) localStorage.setItem("akaji-explainer-v1",JSON.stringify(o.akaji));
  }catch(e){ showToast("設定を書き込めませんでした（容量不足の可能性）"); return; }
  alert(`読み込みました。履歴を${add.length}件追加しました。`);
  location.reload();
}
// ---------- v7.39: 別の端末と同期（履歴だけを合わせる） ----------
async function copyForSync(){
  const text=buildBackup();
  try{ await navigator.clipboard.writeText(text); showToast("コピーしました。もう一方の端末に貼り付けて「同期する」を押してください",3200); }
  catch(e){ syncText.value=text; syncText.focus(); syncText.select(); showToast("自動でコピーできませんでした。欄の文字を長押しでコピーしてください",3200); }
}
function runSync(){
  let o; try{ o=parseBackup(syncText.value); }catch(e){ showToast(e.message,3200); return; }
  const res=mergeHistory(o.history,o.deleted); if(!res) return;
  syncText.value="";
  const parts=[]; if(res.added) parts.push(`${res.added}件追加`); if(res.updated) parts.push(`${res.updated}件更新`); if(res.removed) parts.push(`${res.removed}件削除`);
  const head=parts.length?`同期しました：${parts.join("・")}。`:"この端末はすでに最新です。";
  const tail=res.theyLack?`<br><strong>もう一方の端末には、まだこの端末の記録が反映されていません。</strong>この端末で「同期用にコピー」を押して、もう一方の端末に貼り付けてください。`:"<br>2台の履歴がそろいました。";
  syncResult.innerHTML=head+tail; syncResult.hidden=false;
  showToast(parts.length?head:"すでに最新です"); requestPersist().then(renderStorageStatus);
}
function restoreBackupText(){ try{ applyBackup(parseBackup(backupText.value)); }catch(e){ showToast(e.message); } }
function restoreBackupFile(input){
  const f=input.files&&input.files[0]; input.value=""; if(!f) return;
  f.text().then(t=>applyBackup(parseBackup(t))).catch(e=>showToast(e.message||"ファイルを読み込めませんでした"));
}

loadState();saveState();render();
initInstallHint(); requestPersist().then(renderStorageStatus);
if(LIGHT_MQ&&LIGHT_MQ.addEventListener) LIGHT_MQ.addEventListener("change",()=>render());
// Keep the whole-session stopwatch visible while measurement is running.
setInterval(()=>{ if(state.activeTab==="counter" && currentMode().timing.mealStart && !currentMode().timing.mealEnd) renderTiming(); },250);
