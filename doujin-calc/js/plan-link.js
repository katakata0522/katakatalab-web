const fields = {
  p: 'customPrice', n: 'copies', ns: 'nonSale', c: 'costTotal', cm: 'costMode',
  cu: 'costUnit', dl: 'deadlineType', chm: 'changeMode', f: 'fixedFee',
  s: 'shippingFee', o: 'otherFee', nu: 'noveltyUnit', nc: 'noveltyCopies',
  am: 'anthoMembers', ap: 'anthoPageFee', cl: 'isCashless', clr: 'cashlessRatio',
  sp: 'soldPercent'
};
const fragmentPrefix = '#plan?';
const previewPrefix = 'doujin_calc_shared_view_';

export function createPlanLink(state, location) {
  const params = new URLSearchParams();
  for (const [key, field] of Object.entries(fields)) {
    if (field === 'costUnit' && state.costMode !== 'unit') continue;
    const value = state[field];
    params.set(key, field === 'isCashless' ? (value ? '1' : '0') : String(value));
  }
  return location.origin + location.pathname + fragmentPrefix + params;
}

export function captureSharedPlan(browser) {
  const { location, history } = browser;
  const search = new URLSearchParams(location.search);
  const legacy = search.has('n') || search.has('p');
  const fragment = (location.hash || '').startsWith(fragmentPrefix);
  if (!legacy && !fragment) return null;

  const source = fragment ? new URLSearchParams(location.hash.slice(fragmentPrefix.length)) : search;
  const plan = {};
  for (const [key, field] of Object.entries(fields)) {
    const value = source.get(key);
    if (value !== null && value.length <= 64) plan[field] = value;
  }
  if (legacy) for (const key of Object.keys(fields)) search.delete(key);
  const remaining = search.toString();
  const cleanLocation = location.pathname + (remaining ? '?' + remaining : '')
    + (fragment ? '' : location.hash || '');
  const nextHistory = { ...history.state };
  delete nextHistory.doujinPlanView;
  try {
    // Keep a shared preview across reloads without replacing this device's saved plan.
    const id = crypto.randomUUID();
    browser.sessionStorage.setItem(previewPrefix + id, JSON.stringify(plan));
    nextHistory.doujinPlanView = id;
  } catch { /* Storage is optional. The current page can still open the link. */ }
  try { history.replaceState(nextHistory, '', cleanLocation); } catch { /* Keep the plan usable. */ }
  return plan;
}

// Loaded in the head before analytics. The history entry contains only an opaque preview ID.
let initialPlan = typeof window === 'undefined' ? null : captureSharedPlan(window);

export function takeSharedPlan(browser) {
  const plan = initialPlan || captureSharedPlan(browser);
  initialPlan = null;
  if (plan) return plan;
  const id = browser.history.state?.doujinPlanView;
  if (!id) return null;
  try { return JSON.parse(browser.sessionStorage.getItem(previewPrefix + id)); }
  catch { return null; }
}

export function finishSharedPreview(browser) {
  const id = browser.history.state?.doujinPlanView;
  if (id) {
    try { browser.sessionStorage.removeItem(previewPrefix + id); } catch { /* Storage is optional. */ }
  }
}
