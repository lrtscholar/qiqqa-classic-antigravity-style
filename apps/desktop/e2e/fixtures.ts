import { test as base, expect, type Page } from '@playwright/test';

/**
 * In-page WCAG audit: contrast of every visible text node against its composited background,
 * hard-clipped single-line text (overflow hidden without ellipsis), document-level horizontal
 * overflow and status-bar height. Elements inside canvas/svg/PDF text layers are skipped because
 * they are not CSS-rendered text the shell controls.
 */
export const AUDIT_SCRIPT = `
{
  // Accessible name in accname order: aria-labelledby, aria-label, <label>, visible content (buttons, links,
  // tabs) or value, and only then title/placeholder. Visible "×" beats a title, so it must carry an aria-label.
  const visibleText=(n)=>{let t='';for(const c of n.childNodes){if(c.nodeType===3)t+=c.textContent;else if(c.nodeType===1){if(c.getAttribute('aria-hidden')==='true'||getComputedStyle(c).display==='none')continue;t+=c.getAttribute('aria-label')||(c.tagName==='IMG'?c.getAttribute('alt')||'':visibleText(c));}}return t;};
  window.__folioAccName=(el)=>{
    const lb=el.getAttribute('aria-labelledby');
    if(lb){const t=lb.split(/\\s+/).map((id)=>document.getElementById(id)?.textContent||'').join(' ').trim();if(t)return t;}
    const al=(el.getAttribute('aria-label')||'').trim();if(al)return al;
    if(el.labels&&el.labels[0]){const t=(el.labels[0].textContent||'').trim();if(t)return t;}
    if(el.tagName==='SELECT'){const t=(el.selectedOptions[0]?.textContent||'').trim();if(t)return t;}
    else if(el.tagName==='INPUT'&&/^(submit|button|reset)$/.test(el.type)){if(el.value.trim())return el.value.trim();}
    else if(el.tagName!=='INPUT'&&el.tagName!=='TEXTAREA'){const t=visibleText(el).trim();if(t)return t;}
    return (el.getAttribute('title')||el.getAttribute('placeholder')||'').trim();
  };
}
window.__folioAudit = function () {
  function parse(c){const m=c.match(/rgba?\\(([^)]+)\\)/);if(!m)return null;const p=m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number);return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1};}
  function lum(c){const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b);}
  function blend(top,bot){const a=top.a;return {r:top.r*a+bot.r*(1-a),g:top.g*a+bot.g*(1-a),b:top.b*a+bot.b*(1-a),a:1};}
  // All backgrounds the text can sit on: solid layers are composited; CSS gradients contribute each colour stop.
  // The known stationery tile is neutral grain (max alpha 9/255). Include both
  // extrema over each real backing color so a texture cannot hide untested text.
  // Other images can contain arbitrary artwork and still need visual inspection.
  const tile = getComputedStyle(document.documentElement).getPropertyValue('--ll-paper-grain').trim();
  // Vite emits a root-relative unquoted URL. Computed backgrounds expand
  // that into a quoted absolute URL in the WebView and in Chromium.
  const src = tile.startsWith('url(') ? tile.slice(4, -1).replace(/^["']|["']$/g, '') : '';
  const grain = src ? 'url("' + new URL(src, document.baseURI).href + '")' : '';
  function bgsOf(el) {
    const layers = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      let img = cs.backgroundImage;
      if (img && img !== 'none') {
        if (grain && img.includes(grain)) {
          layers.push([{r:29,g:29,b:29,a:9/255}, {r:255,g:255,b:255,a:9/255}]);
          img = img.replace(grain, '');
        }
        if (img.includes('url(')) return null;
        const stops = (img.match(/rgba?\\([^)]+\\)/g) || []).map(parse).filter(Boolean);
        if (stops.length) layers.push(stops);
      }
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) {
        layers.push([c]);
        if (c.a >= 1) break;
      }
    }
    let bases = [{r:255,g:255,b:255,a:1}];
    for (let i = layers.length - 1; i >= 0; i--) {
      const next = [];
      for (const b of bases) for (const c of layers[i]) next.push(blend(c, b));
      bases = next.slice(0, 12);
    }
    return bases;
  }
  let themeId='';try{themeId=JSON.parse(localStorage.getItem('folio_appearance_v7')||'{}').themeId||'';}catch(e){}
  const aaa=themeId.startsWith('hc-');
  const fails=[];let checked=0;const clipped=[];
  for(const el of document.querySelectorAll('body *')){
    if(!(el instanceof HTMLElement)) continue;
    const r=el.getBoundingClientRect(); if(r.width<2||r.height<2||r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth) continue;
    const cs=getComputedStyle(el); if(cs.visibility==='hidden'||Number(cs.opacity)<0.4) continue;
    if(!Array.from(el.childNodes).some(n=>n.nodeType===3&&n.textContent.trim().length>1)) continue;
    if(el.closest('canvas,svg,.textLayer,.pdf-page,.pdf-text-layer,.cm-editor,[data-audit-skip]')) continue;
    const fg=parse(cs.color); const bgs=bgsOf(el); if(!fg||!bgs||!bgs.length) continue;
    let ratio=Infinity; for(const bg of bgs){const f=fg.a<1?blend(fg,bg):fg; const L1=lum(f),L2=lum(bg); ratio=Math.min(ratio,(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05));}
    const size=parseFloat(cs.fontSize); const bold=Number(cs.fontWeight)>=700; const large=size>=24||(bold&&size>=18.66);
    const need=aaa?(large?4.5:7):(large?3:4.5); checked++;
    if(ratio<need-0.005 && !el.disabled && !el.closest('[disabled],[aria-disabled="true"]'))
      fails.push({t:el.textContent.trim().slice(0,40),ratio:+ratio.toFixed(2),cls:String(el.className||'').slice(0,40),id:el.id});
    if((cs.overflow==='hidden'||cs.overflowX==='hidden')&&cs.textOverflow!=='ellipsis'&&el.scrollWidth>el.clientWidth+2&&cs.whiteSpace==='nowrap')
      clipped.push({t:el.textContent.trim().slice(0,40),id:el.id,cls:String(el.className||'').slice(0,30)});
  }
  // SVG text contrast: fill against the last opaque shape drawn under its centre (or the page behind the chart).
  for(const t of document.querySelectorAll('svg text')){
    const tx=(t.textContent||'').trim(); if(tx.length<2||t.closest('[data-audit-skip]')) continue;
    const cs=getComputedStyle(t); if(cs.visibility==='hidden'||cs.display==='none'||Number(cs.opacity)<0.4) continue;
    const b=t.getBoundingClientRect(); if(b.width<2||b.bottom<0||b.top>innerHeight||b.right<0||b.left>innerWidth) continue;
    const fg=parse(cs.fill); if(!fg||fg.a<0.4) continue;
    const svg=t.ownerSVGElement; if(!svg) continue;
    const cx=b.left+b.width/2, cy=b.top+b.height/2; let bg=null;
    for(const sh of svg.querySelectorAll('rect,circle,ellipse,path,polygon')){
      if(sh.compareDocumentPosition(t)&Node.DOCUMENT_POSITION_PRECEDING) continue;
      const sb=sh.getBoundingClientRect(); if(cx<sb.left||cx>sb.right||cy<sb.top||cy>sb.bottom) continue;
      if(sh.tagName!=='rect'&&sh.tagName!=='circle'&&sh.tagName!=='ellipse') continue;
      const f=parse(getComputedStyle(sh).fill); const fo=Number(getComputedStyle(sh).fillOpacity||1);
      if(f&&f.a*fo>=0.9) bg=f;
    }
    const bgs=bg?[bg]:bgsOf(svg); if(!bgs||!bgs.length) continue;
    let ratio=Infinity; for(const g of bgs){const f=fg.a<1?blend(fg,g):fg; const L1=lum(f),L2=lum(g); ratio=Math.min(ratio,(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05));}
    const m=t.getScreenCTM(); const px=parseFloat(cs.fontSize)*(m?Math.hypot(m.a,m.b):1); const bold=Number(cs.fontWeight)>=700; const large=px>=24||(bold&&px>=18.66);
    const need=aaa?(large?4.5:7):(large?3:4.5); checked++;
    if(ratio<need-0.005) fails.push({t:'svg: '+tx.slice(0,36),ratio:+ratio.toFixed(2),cls:'svg-text',id:''});
  }
  // Placeholder text is text too: it must meet the same contrast as the field's normal text.
  for(const el of document.querySelectorAll('input[placeholder],textarea[placeholder]')){
    if(el.value||!el.placeholder.trim()||el.closest('[data-audit-skip]')) continue;
    const r=el.getBoundingClientRect(); if(r.width<2||r.height<2||r.bottom<0||r.top>innerHeight) continue;
    const fg=parse(getComputedStyle(el,'::placeholder').color); const bgs=bgsOf(el); if(!fg||!bgs||!bgs.length) continue;
    let ratio=Infinity; for(const g of bgs){const f=fg.a<1?blend(fg,g):fg; const L1=lum(f),L2=lum(g); ratio=Math.min(ratio,(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05));}
    const need=aaa?7:4.5; checked++;
    if(ratio<need-0.005) fails.push({t:'placeholder: '+el.placeholder.slice(0,30),ratio:+ratio.toFixed(2),cls:String(el.className||'').slice(0,30),id:el.id});
  }
  // SVG labels: visible <text> boxes inside the same <svg> must not overlap each other.
  const svgOverlaps=[];
  for(const svg of document.querySelectorAll('svg')){
    const sr=svg.getBoundingClientRect(); if(sr.width<40||sr.height<40||sr.bottom<0||sr.top>innerHeight) continue;
    const boxes=[];
    for(const t of svg.querySelectorAll('text')){const tx=(t.textContent||'').trim(); if(tx.length<2) continue; const cs=getComputedStyle(t); if(cs.visibility==='hidden'||cs.display==='none'||Number(cs.opacity)<0.4) continue; const b=t.getBoundingClientRect(); if(b.width<2) continue; boxes.push({tx,b});}
    for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i].b,c=boxes[j].b;const ox=Math.min(a.right,c.right)-Math.max(a.left,c.left);const oy=Math.min(a.bottom,c.bottom)-Math.max(a.top,c.top);if(ox>2&&oy>3)svgOverlaps.push(boxes[i].tx.slice(0,24)+' / '+boxes[j].tx.slice(0,24));}
  }
  // Chart and diagram labels must render at a readable size (at least 11 CSS px after viewBox scaling).
  const smallSvgText=[];
  for(const t of document.querySelectorAll('svg text')){
    const tx=(t.textContent||'').trim(); if(tx.length<2||t.closest('[data-audit-skip]')) continue;
    const cs=getComputedStyle(t); if(cs.visibility==='hidden'||cs.display==='none'||Number(cs.opacity)<0.4) continue;
    const b=t.getBoundingClientRect(); if(b.width<2||b.bottom<0||b.top>innerHeight||b.right<0||b.left>innerWidth) continue;
    const m=t.getScreenCTM(); const k=m?Math.hypot(m.a,m.b):1; const px=parseFloat(cs.fontSize)*k;
    if(px<10.95) smallSvgText.push(tx.slice(0,24)+' @'+px.toFixed(1)+'px');
  }
  // Chart nodes: filled circles in the same <svg> must not sit on top of each other.
  const nodeOverlaps=[];
  for(const svg of document.querySelectorAll('svg')){
    const sr=svg.getBoundingClientRect(); if(sr.width<120||sr.height<80||sr.bottom<0||sr.top>innerHeight) continue;
    const scale=svg.viewBox&&svg.viewBox.baseVal&&svg.viewBox.baseVal.width?sr.width/svg.viewBox.baseVal.width:1;
    // Radius includes half the outline (selection and seed rings), and nodes need 2px of clear space.
    const cs=[...svg.querySelectorAll('circle')].map(c=>{const b=c.getBoundingClientRect();const sw=getComputedStyle(c).stroke!=='none'?(parseFloat(getComputedStyle(c).strokeWidth)||0)*scale/2:0;return {x:b.left+b.width/2,y:b.top+b.height/2,r:b.width/2+sw,core:b.width/2,fill:c.getAttribute('fill')};}).filter(c=>c.core>=6&&c.fill&&c.fill!=='none');
    for(let i=0;i<cs.length;i++)for(let j=i+1;j<cs.length;j++){const a=cs[i],c=cs[j];const d=Math.hypot(a.x-c.x,a.y-c.y);if(d>1&&d<(a.r+c.r)+2)nodeOverlaps.push(Math.round(a.x)+','+Math.round(a.y)+' / '+Math.round(c.x)+','+Math.round(c.y));}
  }
  // HTML text drawn over other visible text (e.g. toolbar captions spilling into neighbours).
  const textOverlaps=[];
  {
    const runs=[];
    // Visible box of an element after every overflow-clipping ancestor (text past an ellipsis or a scroll edge is not drawn).
    const clipCache=new Map();
    const clipOf=(el)=>{
      if(clipCache.has(el)) return clipCache.get(el);
      let box={left:0,top:0,right:innerWidth,bottom:innerHeight};
      const parent=el.parentElement; if(parent&&parent!==document.body){const pb=clipOf(parent); if(!pb){clipCache.set(el,null);return null;} box=pb;}
      const cs=getComputedStyle(el);
      if(cs.overflowX!=='visible'||cs.overflowY!=='visible'){const r=el.getBoundingClientRect();box={left:Math.max(box.left,r.left),top:Math.max(box.top,r.top),right:Math.min(box.right,r.right),bottom:Math.min(box.bottom,r.bottom)};}
      const res=box.right-box.left>1&&box.bottom-box.top>1?box:null; clipCache.set(el,res); return res;
    };
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    let n; const range=document.createRange();
    while((n=walker.nextNode())){
      if(!n.textContent||n.textContent.trim().length<2) continue;
      const el=n.parentElement; if(!el||el.closest('svg,canvas,.textLayer,.pdf-page,.pdf-text-layer,.cm-editor,[data-audit-skip],[hidden],option,select,script,style')) continue;
      const cs=getComputedStyle(el); if(cs.visibility==='hidden'||Number(cs.opacity)<0.4) continue;
      // Text inside a closed <details> (other than its summary) is not drawn.
      const det=el.closest('details'); if(det&&!det.open&&!el.closest('summary')) continue;
      range.selectNodeContents(n);
      const clip=clipOf(el); if(!clip) continue;
      for(const r0 of range.getClientRects()){ const r={left:Math.max(r0.left,clip.left),right:Math.min(r0.right,clip.right),top:Math.max(r0.top,clip.top),bottom:Math.min(r0.bottom,clip.bottom)}; r.width=r.right-r.left; r.height=r.bottom-r.top; if(r.width<3||r.height<3||r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth) continue; runs.push({el,r,t:n.textContent.trim().slice(0,24)}); }
      if(runs.length>4000) break;
    }
    runs.sort((a,b)=>a.r.left-b.r.left);
    for(let i=0;i<runs.length;i++){
      const A=runs[i];
      for(let j=i+1;j<runs.length&&runs[j].r.left<A.r.right-2;j++){
        const B=runs[j]; if(A.el===B.el||A.el.contains(B.el)||B.el.contains(A.el)) continue;
        const ox=Math.min(A.r.right,B.r.right)-Math.max(A.r.left,B.r.left); const oy=Math.min(A.r.bottom,B.r.bottom)-Math.max(A.r.top,B.r.top);
        if(ox<=2||oy<=Math.min(A.r.height,B.r.height)*0.35) continue;
        const cx=Math.max(A.r.left,B.r.left)+ox/2, cy=Math.max(A.r.top,B.r.top)+oy/2;
        const hit=document.elementFromPoint(cx,cy); if(!hit) continue;
        const top=hit.contains(A.el)||hit===A.el?A:hit.contains(B.el)||hit===B.el?B:null;
        const low=top===A?B:A;
        if(!top){ if(!(A.el.contains(hit)||B.el.contains(hit))) continue; }
        // If anything opaque sits between the upper text and the lower one, the lower text is covered, not overlapping.
        let e=hit,covered=false; while(e&&!e.contains(low.el)){const ecs=getComputedStyle(e);if(ecs.backgroundImage&&ecs.backgroundImage!=='none'){covered=true;break;}const bg=ecs.backgroundColor;const m=bg.match(/rgba?\(([^)]+)\)/);if(m){const p=m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);if((p.length<4?1:p[3])>0.5){covered=true;break;}}e=e.parentElement;}
        if(!covered) textOverlaps.push(A.t+' / '+B.t);
        if(textOverlaps.length>20) break;
      }
    }
  }
  // Text cut off by an overflow:hidden ancestor (no ellipsis, no way to scroll to it) is hard clipping too.
  const hiddenClips=[];
  {
    const walker2=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT); let tn; const rg=document.createRange();
    while((tn=walker2.nextNode())&&hiddenClips.length<12){
      const tx=(tn.textContent||'').trim(); if(tx.length<3) continue;
      const el=tn.parentElement; if(!el||el.closest('svg,canvas,.textLayer,.pdf-page,.pdf-text-layer,.cm-editor,[data-audit-skip],[hidden],option,select,script,style,textarea')) continue;
      const cs=getComputedStyle(el); if(cs.visibility==='hidden'||Number(cs.opacity)<0.4) continue;
      rg.selectNodeContents(tn); const rr=rg.getBoundingClientRect(); if(rr.width<3||rr.height<3||rr.bottom<0||rr.top>innerHeight||rr.right<0||rr.left>innerWidth) continue;
      let a=el, ellipsis=false;
      while(a&&a!==document.body){
        const acs=getComputedStyle(a);
        if(acs.textOverflow==='ellipsis') ellipsis=true;
        if(acs.overflowX==='auto'||acs.overflowX==='scroll') break;
        if(acs.overflowX==='hidden'||acs.overflowX==='clip'){
          const ar=a.getBoundingClientRect();
          if(!ellipsis&&(rr.right>ar.right+3||rr.left<ar.left-3)&&ar.width>8){hiddenClips.push(tx.slice(0,30)+' ['+(a.id||String(a.className||a.tagName).slice(0,24))+']');}
          break;
        }
        a=a.parentElement;
      }
    }
  }
  // Ellipsis-truncated text must expose its full text (title, aria-label or an ancestor's title).
  const silentTruncation=[];
  for(const el of document.querySelectorAll('body *')){
    if(!(el instanceof HTMLElement)) continue; const cs=getComputedStyle(el);
    if(cs.textOverflow!=='ellipsis'||el.scrollWidth<=el.clientWidth+2) continue;
    const r=el.getBoundingClientRect(); if(r.width<2||r.bottom<0||r.top>innerHeight) continue;
    if(!(el.textContent||'').trim()||el.closest('[title],[aria-label],[data-audit-skip],select,option')) continue;
    silentTruncation.push((el.textContent||'').trim().slice(0,40));
  }
  const accName=window.__folioAccName;
  // Every visible interactive control needs an accessible name.
  const unnamed=[];const placeholderOnly=[];
  for(const el of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=tab]')){
    const r=el.getBoundingClientRect(); if(r.width<2||r.height<2||r.bottom<0||r.top>innerHeight) continue;
    if(el.closest('[data-audit-skip],.cm-editor')) continue;
    const name=accName(el);
    if(name&&!el.getAttribute('aria-label')&&!el.getAttribute('title')&&!(el.labels&&el.labels[0])&&!el.getAttribute('aria-labelledby')&&el.getAttribute('placeholder')&&name===el.getAttribute('placeholder').trim()) placeholderOnly.push(el.tagName.toLowerCase()+(el.id?'#'+el.id:'')+' '+name.slice(0,30));
    // A name made only of symbols or punctuation ("×", "✕", "‹") tells a screen-reader user nothing.
    if(!name||!/[\\p{L}\\p{N}]/u.test(name)) unnamed.push(el.tagName.toLowerCase()+(el.id?'#'+el.id:'')+(el.className?'.'+String(el.className).split(' ')[0]:'')+(name?' "'+name.slice(0,12)+'"':''));
  }
  // Structural checks in the spirit of axe-core rules (duplicate-id-aria, image-alt, aria-roles,
  // aria-valid-attr-value, target-size) without adding a dependency.
  const VALID_ROLES=new Set('alert alertdialog application article banner button cell checkbox columnheader combobox complementary contentinfo definition dialog directory document feed figure form grid gridcell group heading img link list listbox listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio navigation none note option presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status switch tab table tablist tabpanel term textbox timer toolbar tooltip tree treegrid treeitem'.split(' '));
  const idCount=new Map();for(const el of document.querySelectorAll('[id]')){idCount.set(el.id,(idCount.get(el.id)||0)+1);}
  const referenced=new Set();for(const el of document.querySelectorAll('[aria-labelledby],[aria-describedby],[aria-controls],label[for]')){for(const a of ['aria-labelledby','aria-describedby','aria-controls','for']){const v=el.getAttribute(a);if(v)for(const id of v.split(/\\s+/))referenced.add(id);}}
  const dupIds=[...idCount].filter(([id,n])=>n>1&&referenced.has(id)).map(([id])=>id);
  const brokenRefs=[];for(const el of document.querySelectorAll('[aria-labelledby],[aria-describedby]')){for(const a of ['aria-labelledby','aria-describedby']){const v=el.getAttribute(a);if(v)for(const id of v.split(/\\s+/))if(id&&!document.getElementById(id))brokenRefs.push(a+'→'+id);}}
  const badRoles=[];for(const el of document.querySelectorAll('[role]')){for(const r of el.getAttribute('role').trim().split(/\\s+/))if(r&&!VALID_ROLES.has(r))badRoles.push(el.tagName.toLowerCase()+'[role='+r+']');}
  const imgNoAlt=[];for(const el of document.querySelectorAll('img')){const r=el.getBoundingClientRect();if(r.width<2||r.bottom<0||r.top>innerHeight)continue;if(!el.hasAttribute('alt')&&!el.getAttribute('aria-label')&&el.getAttribute('role')!=='presentation')imgNoAlt.push((el.getAttribute('src')||'').slice(0,40));}
  // The active tab of every tab strip must be shown whole, never under the strip's edge or the "more" button.
  const tabsCut=[];
  for(const strip of document.querySelectorAll('.dtl-tabs-scroll')){const sr=strip.getBoundingClientRect();const a=strip.querySelector('.dtl-tab.active');if(!a||sr.width<40)continue;const ar=a.getBoundingClientRect();if(ar.left<sr.left-1||ar.right>sr.right+1)tabsCut.push((a.textContent||'').trim().slice(0,30));}
  // Tabs are shown whole or not at all: no sliver of a scrolled-off tab (a lone "×" or letter) at a strip edge.
  const tabFragments=[];
  for(const strip of document.querySelectorAll('.dtl-tabs-scroll')){const sr=strip.getBoundingClientRect();if(sr.width<40)continue;for(const t of strip.querySelectorAll('.dtl-tab')){if(getComputedStyle(t).visibility==='hidden')continue;const tr=t.getBoundingClientRect();const vis=Math.min(tr.right,sr.right)-Math.max(tr.left,sr.left);if(vis>1&&(tr.left<sr.left-1||tr.right>sr.right+1))tabFragments.push((t.textContent||'').trim().slice(0,20)+' ('+Math.round(vis)+'px shown)');}}
  // Reader pages in a 2-Up/4-Up grid must fit the stage: no page cut at the pane edge.
  const pageClips=[];
  for(const stage of document.querySelectorAll('.pdf-reading-stage')){const grid=stage.querySelector(':scope > .pdf-pages-grid.layout-2up, :scope > .pdf-pages-grid.layout-4up');if(!grid)continue;const sr=stage.getBoundingClientRect();if(sr.width<120)continue;const right=sr.left+stage.clientLeft+stage.clientWidth;for(const p of grid.children){const pr=p.getBoundingClientRect();if(pr.width<2||pr.bottom<sr.top||pr.top>sr.bottom)continue;if(pr.right>right+1||pr.left<sr.left-1)pageClips.push((p.getAttribute('data-page-sheet')||p.id||'page')+' '+Math.round(pr.right-right)+'px past edge');}}
  // A button whose label is wider than the button must end in a real ellipsis (not possible on flex/grid buttons) with a tooltip.
  const clippedButtons=[];
  for(const el of document.querySelectorAll('button')){const r=el.getBoundingClientRect();if(r.width<2||r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth||el.closest('[data-audit-skip],svg'))continue;if(el.scrollWidth<=el.clientWidth+1)continue;const cs=getComputedStyle(el);const ell=cs.textOverflow==='ellipsis'&&!/flex|grid/.test(cs.display)&&(el.title||el.getAttribute('aria-label'));if(!ell)clippedButtons.push((el.textContent||'').trim().slice(0,30)+' '+el.clientWidth+'/'+el.scrollWidth);}
  const smallTargets=[];const wrappedButtons=[];
  // While an aria-modal dialog is open, controls behind it cannot be reached, so only the dialog's own targets count.
  const openModal=[...document.querySelectorAll('[aria-modal="true"]')].filter((m)=>m.getBoundingClientRect().width>0).pop();
  const targetEls=[...document.querySelectorAll('button,a[href],[role=button],[role=tab],select,input:not([type=hidden]),textarea')].filter((el)=>{const r=el.getBoundingClientRect();return r.width>=2&&r.height>=2&&r.bottom>=0&&r.top<=innerHeight&&r.right>=0&&r.left<=innerWidth&&!el.closest('[data-audit-skip],.cm-editor,svg')&&(!openModal||openModal.contains(el));});
  // A checkbox or radio with a <label> can be activated through the label, so the label is part of its target.
  const targetRects=targetEls.map((el)=>{const r=el.getBoundingClientRect();const lb=el.labels&&el.labels[0];if(!lb||!el.matches('input[type=checkbox],input[type=radio]'))return r;const l=lb.getBoundingClientRect();const left=Math.min(r.left,l.left),top=Math.min(r.top,l.top),right=Math.max(r.right,l.right),bottom=Math.max(r.bottom,l.bottom);return {left,top,right,bottom,width:right-left,height:bottom-top};});
  for(const [i,el] of targetEls.entries()){
    if(!el.matches('button,[role=button],[role=tab],select,input[type=checkbox],input[type=radio]')) continue;
    const r=targetRects[i];
    // WCAG 2.5.8: at least 24 x 24 CSS px, unless a 24 px circle centred on it touches no other target
    // (spacing exception) or it is a link-like button inside a sentence (inline exception).
    if(r.width<23.5||r.height<23.5){
      const cx=r.left+r.width/2,cy=r.top+r.height/2;
      const crowded=targetRects.some((o,j)=>{if(j===i)return false;const nx=Math.max(o.left,Math.min(cx,o.right)),ny=Math.max(o.top,Math.min(cy,o.bottom));return Math.hypot(nx-cx,ny-cy)<12;});
      const inline=el.classList.contains('q-hyperlink')&&getComputedStyle(el).display.startsWith('inline');
      if(crowded&&!inline) smallTargets.push(el.tagName.toLowerCase()+(el.id?'#'+el.id:'')+(el.className&&typeof el.className==='string'?'.'+el.className.split(' ')[0]:'')+(el.tagName==='INPUT'&&el.parentElement?'<'+el.parentElement.tagName.toLowerCase()+'.'+String(el.parentElement.className).split(' ')[0]:'')+' '+((el.textContent||el.getAttribute('aria-label')||'').trim().slice(0,20))+' '+Math.round(r.width)+'x'+Math.round(r.height));
    }
    if(el.tagName==='BUTTON'){const txt=(el.textContent||'').trim();const words=txt.split(/\\s+/).filter(Boolean).length;
      if(words>0&&words<=3){
        // One text run broken over several lines means the label wrapped. Separate runs stacked on purpose
        // (an interval over a rating, an icon over a label) are not wrapping.
        const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let n;let wrapped=false;while((n=walker.nextNode())){if(!n.textContent.trim())continue;const r2=document.createRange();r2.selectNodeContents(n);const tops=[];for(const rc of r2.getClientRects())if(rc.width>1)tops.push(rc.top);if(tops.length>1&&Math.max(...tops)-Math.min(...tops)>6)wrapped=true;}
        if(wrapped)wrappedButtons.push(txt.slice(0,30));}}
  }
  const sb=document.querySelector('.qiqqa-statusbar');
  return {dupIds:dupIds.slice(0,10),brokenRefs:brokenRefs.slice(0,10),badRoles:badRoles.slice(0,10),imgNoAlt:imgNoAlt.slice(0,10),smallTargets:smallTargets.slice(0,15),smallTargetCount:smallTargets.length,wrappedButtons:wrappedButtons.slice(0,10),tabsCut,pageClips:pageClips.slice(0,10),tabFragments:tabFragments.slice(0,10),clippedButtons:clippedButtons.slice(0,10),checked,fails:fails.length,failSamples:fails.slice(0,10),clipped:clipped.slice(0,10),clippedCount:clipped.length,
    hOverflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,
    touchMode:document.documentElement.dataset.touch==='true',
    statusbarH:sb?Math.round(sb.getBoundingClientRect().height):0,
    svgOverlaps:svgOverlaps.slice(0,10),svgOverlapCount:svgOverlaps.length,aaa,
    smallSvgText:smallSvgText.slice(0,10),smallSvgTextCount:smallSvgText.length,
    nodeOverlaps:nodeOverlaps.slice(0,10),nodeOverlapCount:nodeOverlaps.length,
    textOverlaps:textOverlaps.slice(0,10),textOverlapCount:textOverlaps.length,
    hiddenClips:hiddenClips.slice(0,10),hiddenClipCount:hiddenClips.length,
    silentTruncation:silentTruncation.slice(0,10),silentTruncationCount:silentTruncation.length,
    unnamedControls:unnamed.slice(0,10),unnamedCount:unnamed.length,placeholderOnly:placeholderOnly.slice(0,10),placeholderOnlyCount:placeholderOnly.length};
};`;

export interface AuditResult {
  dupIds: string[];
  brokenRefs: string[];
  badRoles: string[];
  imgNoAlt: string[];
  smallTargets: string[];
  smallTargetCount: number;
  wrappedButtons: string[];
  tabsCut: string[];
  tabFragments: string[];
  pageClips: string[];
  clippedButtons: string[];
  checked: number;
  fails: number;
  failSamples: { t: string; ratio: number; cls: string; id: string }[];
  clipped: { t: string; id: string; cls: string }[];
  clippedCount: number;
  hOverflow: boolean;
  touchMode?: boolean;
  statusbarH: number;
  svgOverlaps: string[];
  smallSvgText: string[];
  smallSvgTextCount: number;
  aaa: boolean;
  nodeOverlaps: string[];
  nodeOverlapCount: number;
  textOverlaps: string[];
  textOverlapCount: number;
  hiddenClips: string[];
  hiddenClipCount: number;
  svgOverlapCount: number;
  silentTruncation: string[];
  silentTruncationCount: number;
  unnamedControls: string[];
  unnamedCount: number;
  placeholderOnly: string[];
  placeholderOnlyCount: number;
}

export async function audit(page: Page): Promise<AuditResult> {
  return page.evaluate(() => (window as unknown as { __folioAudit: () => AuditResult }).__folioAudit());
}

/** Lists every accessibility and layout problem in an audit, one line per kind. */
export function accessibilityProblems(r: AuditResult, where: string): string[] {
  const checks: [unknown, string][] = [
    [r.failSamples, `text below WCAG ${r.aaa ? 'AAA' : 'AA'} contrast`],
    [r.clipped, 'hard-clipped text'],
    [r.hiddenClips, 'text cut off by a hidden-overflow container'],
    [r.svgOverlaps, 'overlapping chart labels'],
    [r.smallSvgText, 'chart labels smaller than 11px'],
    [r.nodeOverlaps, 'overlapping chart nodes'],
    [r.textOverlaps, 'text drawn over other text'],
    [r.unnamedControls, 'controls without accessible names'],
    [r.silentTruncation, 'truncated text without full-text tooltip'],
    [r.dupIds, 'duplicate ids that ARIA or labels point at'],
    [r.brokenRefs, 'aria-labelledby/describedby pointing at missing ids'],
    [r.badRoles, 'invalid ARIA roles'],
    [r.imgNoAlt, 'images without alt text'],
    [r.smallTargets, 'controls smaller than 24 x 24 px (WCAG 2.5.8)'],
    [r.wrappedButtons, 'short button labels wrapped onto several lines'],
    [r.tabsCut, 'active tab cut off by the tab strip edge'],
    [r.tabFragments, 'partly shown tabs at a tab strip edge'],
    [r.pageClips, 'reader pages cut off at the stage edge in 2-Up/4-Up'],
    [r.clippedButtons, 'button labels clipped without an ellipsis and tooltip'],
    [r.placeholderOnly, 'fields labelled only by a placeholder'],
  ];
  const out: string[] = [];
  for (const [list, what] of checks) {
    if (Array.isArray(list) && list.length) out.push(`${where}: ${what} ${JSON.stringify(list)}`);
  }
  if (r.hOverflow) out.push(`${where}: page scrolls horizontally`);
  // A single row of 44px touch buttons plus the status bar border.
  if (r.statusbarH > (r.touchMode ? 46 : 36)) out.push(`${where}: status bar wrapped to more than one row (${r.statusbarH}px)`);
  return out;
}

export function expectAccessible(r: AuditResult, where: string) {
  if (process.env.AUDIT_REPORT) console.log('AUDIT', where, JSON.stringify({ aaa: r.aaa, fails: r.failSamples, nodes: r.nodeOverlaps, text: r.textOverlaps, svg: r.svgOverlaps, hclip: r.hiddenClips, hcc: r.hiddenClipCount, small: r.smallSvgText, sc: r.smallSvgTextCount, trunc: r.silentTruncation, tc: r.silentTruncationCount, unnamed: r.unnamedControls, uc: r.unnamedCount, dup: r.dupIds, refs: r.brokenRefs, roles: r.badRoles, alt: r.imgNoAlt, tgt: r.smallTargets, tgc: r.smallTargetCount, wrap: r.wrappedButtons, ph: r.placeholderOnly }));
  expect(accessibilityProblems(r, where)).toEqual([]);
}

/** Clicks a toolbar button, opening its toolbar's More menu first when the button has been moved there. */
export async function clickToolbarButton(page: Page, selector: string) {
  const btn = page.locator(selector).first();
  const more = page.locator(`.tb-more-wrap:has(${selector})`).first().locator('.tb-more-btn');
  // Late PDF hydration can remount the entire toolbar, closing More while
  // the control settles. Reopen it during actionability checks only. Never
  // replay the action itself, which could create or delete data.
  await expect(async () => {
    if (!await btn.isVisible() && await more.isVisible() && await more.getAttribute('aria-expanded') !== 'true') {
      await more.click({ timeout: 1500 });
    }
    await btn.click({ trial: true, timeout: 1500 });
  }).toPass({ timeout: 12000, intervals: [100, 200, 450] });
  await btn.click();
}

/** Opens the command palette and runs the first action matching `query`. */
export async function runPaletteAction(page: Page, query: string) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  const input = page.locator('#qcp-input');
  await expect(input).toBeVisible();
  await input.fill(query);
  await page.waitForTimeout(120);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
}

interface Fixtures {
  pageErrors: string[];
  externalRequests: string[];
  themeId: string;
}

/**
 * Every test starts on a fresh profile with the persona's palette, records uncaught page errors
 * and blocks (and records) every request that leaves 127.0.0.1, so features must work offline.
 */
export const test = base.extend<Fixtures>({
  themeId: async ({}, use, testInfo) => {
    await use(String((testInfo.project.metadata as { theme?: string }).theme ?? 'looseleaf'));
  },
  pageErrors: async ({ page }, use) => {
    const errs: string[] = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await use(errs);
  },
  // Automatic, so every test is offline even when it does not ask for the request log
  // (CI runners have internet; without this a test could pass or fail on live data).
  externalRequests: [
    async ({ page }, use) => {
      const ext: string[] = [];
      await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
        ext.push(route.request().url());
        return route.abort('internetdisconnected');
      });
      await use(ext);
    },
    { auto: true },
  ],
  page: async ({ page, themeId }, use) => {
    await page.addInitScript(AUDIT_SCRIPT);
    await page.addInitScript((t) => {
      if (!sessionStorage.getItem('__e2e_seeded')) {
        sessionStorage.setItem('__e2e_seeded', '1');
        localStorage.setItem('folio_appearance_v7', JSON.stringify({ themeId: t }));
      }
    }, themeId);
    await use(page);
  },
});

export async function boot(page: Page) {
  await page.goto('/');
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await expect(page.locator('#dtl-root')).toBeVisible();
  await page.waitForTimeout(600);
}

export { expect };
