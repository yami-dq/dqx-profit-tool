// Shared limited-access gate for every page (v7.31).
// Change ACCESS_PHRASE to rotate the Discord passphrase.
// This is client-side only; it is a sharing deterrent, not strong authentication.
(function(){
  const ACCESS_PHRASE="kakera";
  const ACCESS_KEY="dqx-profit-access-v1";
  let ok=false;
  try{ ok=localStorage.getItem(ACCESS_KEY)==="ok"; }catch(e){}
  if(ok) return;
  // Hide the page before it paints, so nothing shows behind the gate.
  document.documentElement.classList.add("access-locked");
  function mount(){
    const gate=document.createElement("div");
    gate.id="accessGate"; gate.className="access-gate";
    gate.innerHTML='<div class="access-gate-card">'+
      '<div class="access-gate-title">輝晶獣 利益シミュレーター</div>'+
      '<p>このツールは限定公開中です。</p>'+
      '<label for="accessPhrase">合言葉</label>'+
      '<input id="accessPhrase" type="password" autocomplete="off" placeholder="合言葉を入力">'+
      '<button id="accessSubmit" type="button">開く</button>'+
      '<div id="accessError" class="access-error" aria-live="polite"></div>'+
      '<p class="access-gate-note">一度認証すると、この端末では次回から入力を省略します。</p></div>';
    document.body.prepend(gate);
    const input=gate.querySelector("#accessPhrase"),error=gate.querySelector("#accessError");
    const tryOpen=()=>{
      if(input.value===ACCESS_PHRASE){
        try{ localStorage.setItem(ACCESS_KEY,"ok"); }catch(e){}
        gate.remove(); document.documentElement.classList.remove("access-locked");
        window.dispatchEvent(new Event("resize"));
      }else{ error.textContent="合言葉が違います。"; input.select(); }
    };
    gate.querySelector("#accessSubmit").addEventListener("click",tryOpen);
    input.addEventListener("keydown",e=>{ if(e.key==="Enter") tryOpen(); });
    setTimeout(()=>input.focus(),0);
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",mount);
  else mount();
})();
