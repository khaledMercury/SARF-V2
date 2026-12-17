/* SARF financial domain: all money is stored as integer halalas. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SarfCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MAX_HALALAS = Number.MAX_SAFE_INTEGER;
  const uid = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : `sarf-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  function toHalalas(value) {
    const raw = String(value ?? '').trim().replace(/,/g, '');
    if (!raw || !/^\d+(?:\.\d+)?$/.test(raw)) throw new Error('Amount must be a non-negative number');
    const [whole, fraction=''] = raw.split('.');
    const firstTwo = (fraction + '00').slice(0, 2);
    let h = Number(whole) * 100 + Number(firstTwo);
    if (fraction.length > 2 && Number(fraction[2]) >= 5) h += 1;
    if (!Number.isSafeInteger(h) || h > MAX_HALALAS) throw new Error('Amount is too large');
    return h;
  }
  const fromHalalas = h => { if (!Number.isSafeInteger(h) || h < 0) throw new Error('Invalid halalas'); return h / 100; };
  const monthKey = date => { if (typeof date === 'string' && /^\d{4}-\d{2}/.test(date)) return date.slice(0, 7); const d = new Date(date); if (Number.isNaN(d.getTime())) throw new Error('Invalid date'); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; };
  const shiftMonth = (key, delta) => { const [y,m] = key.split('-').map(Number); const d = new Date(y, m-1+delta, 1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; };
  const cleanText = (v, max=120) => String(v ?? '').trim().slice(0,max);
  const todayStr = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`; };
  function createState() {
    const now = new Date();
    return {
      version: 1,
      profile: { language:'ar', theme:'light', currency:'SAR', plan:'free', notifications:true, thresholds:[50,75,90,100], carryForward:false },
      budgets: { [monthKey(now)]: { total: 0, carry: 0 } },
      categories: [], transactions: [], wishlist: [], goals: [], notices: [],
      createdAt: now.toISOString()
    };
  }
  function normalizeState(s) {
    if (!s || typeof s !== 'object') return createState();
    const base = createState();
    return { ...base, ...s, profile:{...base.profile,...(s.profile||{})}, budgets:s.budgets||base.budgets,
      categories:Array.isArray(s.categories)?s.categories:[], transactions:Array.isArray(s.transactions)?s.transactions:[],
      wishlist:Array.isArray(s.wishlist)?s.wishlist:[], goals:Array.isArray(s.goals)?s.goals:[], notices:Array.isArray(s.notices)?s.notices:[] };
  }
  function computeBudget(state, key) {
    const prevKey = shiftMonth(key,-1), prev = state.budgets[prevKey] || {total:0,carry:0};
    let carry = 0;
    if (state.profile.carryForward) {
      const prevSpent = state.transactions.filter(t=>monthKey(t.date)===prevKey).reduce((a,t)=>a+t.amount,0);
      carry = Math.max(0, prev.total + prev.carry - prevSpent);
    }
    return { total: prev.total, carry };
  }
  function ensureBudget(state, key) { if (!state.budgets[key]) state.budgets[key] = computeBudget(state, key); return state.budgets[key]; }
  function peekBudget(state, key) { return state.budgets[key] || computeBudget(state, key); }
  function addCategory(state, input) {
    const name=cleanText(input.name,40); if (!name) throw new Error('Category name is required');
    if (state.categories.some(c=>!c.archived && c.name.toLocaleLowerCase()===name.toLocaleLowerCase())) throw new Error('Category already exists');
    if (state.profile.plan!=='pro' && state.categories.filter(c=>!c.archived).length>=5) throw new Error('Free plan allows up to 5 active categories');
    const c={id:uid(),name,icon:cleanText(input.icon||'✨',4),color:input.color||'#16856b',description:cleanText(input.description,160),monthlyBudget:toHalalas(input.monthlyBudget||0),carryForward:!!input.carryForward,archived:false,createdAt:new Date().toISOString()};
    state.categories.push(c); return c;
  }
  function updateCategory(state,id,patch) {
    const c=state.categories.find(x=>x.id===id); if(!c) throw new Error('Category not found');
    if(patch.name!==undefined){const n=cleanText(patch.name,40);if(!n)throw new Error('Category name is required');c.name=n;}
    if(patch.icon!==undefined)c.icon=cleanText(patch.icon,4);
    if(patch.color!==undefined)c.color=patch.color;
    if(patch.description!==undefined)c.description=cleanText(patch.description,160);
    if(patch.monthlyBudget!==undefined)c.monthlyBudget=toHalalas(patch.monthlyBudget);
    if(patch.carryForward!==undefined)c.carryForward=!!patch.carryForward;
    if(patch.archived===false&&c.archived&&state.profile.plan!=='pro'&&state.categories.filter(x=>!x.archived).length>=5)throw new Error('Free plan allows up to 5 active categories');
    if(patch.archived!==undefined)c.archived=!!patch.archived;
    if(patch.name!==undefined||patch.color!==undefined)state.transactions.forEach(t=>{if(t.categoryId===c.id){t.categoryName=c.name;t.categoryColor=c.color;}});
    return c;
  }
  function deleteCategory(state,id) { const c=state.categories.find(x=>x.id===id);if(!c)throw new Error('Category not found');c.archived=true; }
  function addTransaction(state,input) {
    const name=cleanText(input.name,100);if(!name)throw new Error('Purchase name is required');
    const amount=toHalalas(input.amount);if(amount<=0)throw new Error('Amount must be greater than zero');
    const cat=state.categories.find(c=>c.id===input.categoryId);
    if(!cat || cat.archived)throw new Error('Choose an active category');
    const date=input.date||todayStr(); if(Number.isNaN(new Date(date).getTime()))throw new Error('Invalid date');
    const t={id:uid(),name,amount,categoryId:cat.id,categoryName:cat.name,categoryColor:cat.color,date,notes:cleanText(input.notes,500),merchant:cleanText(input.merchant,100),image:input.image||null,createdAt:new Date().toISOString()};
    state.transactions.push(t); return t;
  }
  function updateTransaction(state,id,patch) {
    const t=state.transactions.find(x=>x.id===id);if(!t)throw new Error('Transaction not found');
    if(patch.name!==undefined){const n=cleanText(patch.name,100);if(!n)throw new Error('Purchase name is required');t.name=n;}
    if(patch.amount!==undefined){const a=toHalalas(patch.amount);if(a<=0)throw new Error('Amount must be greater than zero');t.amount=a;}
    if(patch.date!==undefined){if(Number.isNaN(new Date(patch.date).getTime()))throw new Error('Invalid date');t.date=patch.date;}
    if(patch.categoryId!==undefined&&patch.categoryId!==t.categoryId){const c=state.categories.find(x=>x.id===patch.categoryId);if(!c)throw new Error('Category not found');if(c.archived)throw new Error('Choose an active category');t.categoryId=c.id;t.categoryName=c.name;t.categoryColor=c.color;}
    for(const k of ['notes','merchant'])if(patch[k]!==undefined)t[k]=cleanText(patch[k],k==='notes'?500:100);
    return t;
  }
  function deleteTransaction(state,id){const i=state.transactions.findIndex(t=>t.id===id);if(i<0)throw new Error('Transaction not found');return state.transactions.splice(i,1)[0];}
  function addWishlist(state,input){const name=cleanText(input.name,100);if(!name)throw new Error('Item name is required');const item={id:uid(),name,targetPrice:toHalalas(input.targetPrice),saved:toHalalas(input.saved||0),categoryId:input.categoryId||null,description:cleanText(input.description,300),priority:input.priority||'medium',targetDate:input.targetDate||'',purchased:false,createdAt:new Date().toISOString()};if(item.saved>item.targetPrice)throw new Error('Saved amount cannot exceed target');state.wishlist.push(item);return item;}
  function addGoal(state,input){const name=cleanText(input.name,100);if(!name)throw new Error('Goal name is required');const target=toHalalas(input.target);if(!target)throw new Error('Target must be greater than zero');const current=toHalalas(input.current||0);if(current>target)throw new Error('Current savings cannot exceed target');const g={id:uid(),name,target,current,targetDate:input.targetDate||'',createdAt:new Date().toISOString()};state.goals.push(g);return g;}
  function summary(state,key=monthKey(new Date())) {
    const b=peekBudget(state,key), tx=state.transactions.filter(t=>monthKey(t.date)===key), spent=tx.reduce((a,t)=>a+t.amount,0), available=b.total+b.carry;
    const cats=state.categories.filter(c=>!c.archived).map(c=>{const list=tx.filter(t=>t.categoryId===c.id),s=list.reduce((a,t)=>a+t.amount,0);return {...c,spent:s,remaining:c.monthlyBudget-s,percent:c.monthlyBudget?Math.round(s/c.monthlyBudget*100):0,count:list.length};});
    const allocated=cats.reduce((a,c)=>a+c.monthlyBudget,0);
    return {key,total:b.total,carry:b.carry,available,spent,remaining:available-spent,percent:available?Math.round(spent/available*100):0,allocated,unallocated:b.total-allocated,categories:cats,transactions:tx};
  }
  function report(state,key=monthKey(new Date())) {
    const s=summary(state,key),prevKey=shiftMonth(key,-1),prev=summary(state,prevKey),days=new Date(Number(key.slice(0,4)),Number(key.slice(5,7)),0).getDate();
    const byDay=s.transactions.reduce((o,t)=>{const d=t.date.slice(-2);o[d]=(o[d]||0)+t.amount;return o;},{});
    const counts={};s.transactions.forEach(t=>{counts[t.name]=(counts[t.name]||0)+1;});
    const ranked=[...s.categories].sort((a,b)=>b.spent-a.spent);
    return {...s,previousSpent:prev.spent,change:prev.spent?Math.round((s.spent-prev.spent)/prev.spent*100):null,dailyAverage:Math.round(s.spent/days),highest:ranked[0]||null,lowest:[...ranked].filter(c=>c.spent>0).sort((a,b)=>a.spent-b.spent)[0]||null,frequent:Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,5),averagePurchase:s.transactions.length?Math.round(s.spent/s.transactions.length):0,byDay};
  }
  function money(h,locale='ar-SA'){return new Intl.NumberFormat(locale,{style:'currency',currency:'SAR',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number.isSafeInteger(h)?h/100:0);}
  return {uid,toHalalas,fromHalalas,monthKey,shiftMonth,todayStr,createState,normalizeState,ensureBudget,peekBudget,addCategory,updateCategory,deleteCategory,addTransaction,updateTransaction,deleteTransaction,addWishlist,addGoal,summary,report,money};
});
