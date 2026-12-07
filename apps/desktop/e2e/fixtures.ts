import { test as base, expect, type Page } from '@playwright/test';

/**
 * In-page WCAG audit: contrast of every visible text node against its composited background,
 * hard-clipped single-line text (overflow hidden without ellipsis), document-level horizontal
 * overflow and status-bar height. Elements inside canvas/svg/PDF text layers are skipped because
 * they are not CSS-rendered text the shell controls.
 */
export const AUDIT_SCRIPT = `
window.__folioAudit = function () {
  function parse(c){const m=c.match(/rgba?\\(([^)]+)\\)/);if(!m)return null;const p=m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number);return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1};}
  function lum(c){const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b);}
  function blend(top,bot){const a=top.a;return {r:top.r*a+bot.r*(1-a),g:top.g*a+bot.g*(1-a),b:top.b*a+bot.b*(1-a),a:1};}
  function bgOf(el){const stack=[];let e=el;while(e&&e.nodeType===1){const cs=getComputedStyle(e);if(cs.backgroundImage&&cs.backgroundImage!=='none'&&!cs.backgroundImage.startsWith('url'))return null;const c=parse(cs.backgroundColor);if(c&&c.a>0){stack.push(c);if(c.a>=1)break;}e=e.parentElement;}let base={r:255,g:255,b:255,a:1};for(let i=stack.length-1;i>=0;i--)base=blend(stack[i],base);return base;}
  const fails=[];let checked=0;const clipped=[];
  for(const el of document.querySelectorAll('body *')){
    if(!(el instanceof HTMLElement)) continue;
    const r=el.getBoundingClientRect(); if(r.width<2||r.height<2||r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth) continue;
    const cs=getComputedStyle(el); if(cs.visibility==='hidden'||Number(cs.opacity)<0.4) continue;
    if(!Array.from(el.childNodes).some(n=>n.nodeType===3&&n.textContent.trim().length>1)) continue;
    if(el.closest('canvas,svg,.textLayer,.pdf-page,.cm-editor,[data-audit-skip]')) continue;
    const fg=parse(cs.color); const bg=bgOf(el); if(!fg||!bg) continue;
    const f=fg.a<1?blend(fg,bg):fg; const L1=lum(f),L2=lum(bg); const ratio=(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
    const size=parseFloat(cs.fontSize); const bold=Number(cs.fontWeight)>=700; const large=size>=24||(bold&&size>=18.66);
    const need=large?3:4.5; checked++;
    if(ratio<need-0.005 && !el.disabled && !el.closest('[disabled],[aria-disabled="true"]'))
      fails.push({t:el.textContent.trim().slice(0,40),ratio:+ratio.toFixed(2),cls:String(el.className||'').slice(0,40),id:el.id});
    if((cs.overflow==='hidden'||cs.overflowX==='hidden')&&cs.textOverflow!=='ellipsis'&&el.scrollWidth>el.clientWidth+2&&cs.whiteSpace==='nowrap')
      clipped.push({t:el.textContent.trim().slice(0,40),id:el.id,cls:String(el.className||'').slice(0,30)});
  }
  const sb=document.querySelector('.qiqqa-statusbar');
  return {checked,fails:fails.length,failSamples:fails.slice(0,10),clipped:clipped.slice(0,10),clippedCount:clipped.length,
    hOverflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,
    statusbarH:sb?Math.round(sb.getBoundingClientRect().height):0};
};`;

export interface AuditResult {
  checked: number;
  fails: number;
  failSamples: { t: string; ratio: number; cls: string; id: string }[];
  clipped: { t: string; id: string; cls: string }[];
  clippedCount: number;
  hOverflow: boolean;
  statusbarH: number;
}

export async function audit(page: Page): Promise<AuditResult> {
  return page.evaluate(() => (window as unknown as { __folioAudit: () => AuditResult }).__folioAudit());
}

export function expectAccessible(r: AuditResult, where: string) {
  expect(r.failSamples, `${where}: text below WCAG AA contrast`).toEqual([]);
  expect(r.clipped, `${where}: hard-clipped text`).toEqual([]);
  expect(r.hOverflow, `${where}: page scrolls horizontally`).toBe(false);
  expect(r.statusbarH, `${where}: status bar wrapped to more than one row`).toBeLessThanOrEqual(36);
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
  externalRequests: async ({ page }, use) => {
    const ext: string[] = [];
    await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
      ext.push(route.request().url());
      return route.abort('internetdisconnected');
    });
    await use(ext);
  },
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
