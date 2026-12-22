import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {houseInsights,monthEndEstimate,recurringCandidates,categoriesAboveUsual} from '../assets/insights.mjs';

const exp=(date,cents,extra={})=>({id:date+cents+(extra.description||''),date,amountCents:cents,categoryId:'supermercato-alimentari',description:'Spesa',billId:null,...extra});
const bill=(nextDue,cents,extra={})=>({id:'b'+nextDue+cents,name:'Luce',nextDue,amountCents:cents,frequency:'monthly',active:true,categoryId:'casa-utenze',...extra});
const ids=list=>list.map(x=>x.id);

test('archivio vuoto: un solo invito a iniziare',()=>{
 const r=houseInsights({month:'2026-12',today:'2026-12-22'});
 assert.deepEqual(ids(r),['start']);
 assert.equal(r[0].action,'add-expense');
});

test('stima di fine mese: ritmo delle spese libere più scadenze aperte del mese',()=>{
 const e=[exp('2026-12-05',10000)];
 const b=[bill('2026-12-28',5000)];
 const r=monthEndEstimate(e,b,'2026-12','2026-12-10');
 assert.equal(r.estimateCents,Math.round(10000/10*31)+5000);
 assert.equal(monthEndEstimate(e,b,'2026-11','2026-12-10'),null,'nessuna stima per i mesi passati');
});

test('budget: avviso quando la stima supera il budget, conferma quando è dentro',()=>{
 const e=[exp('2026-12-02',60000)];
 const over=houseInsights({expenses:e,preferences:{monthlyBudgetCents:100000,lastBackupAt:'2026-12-20T10:00:00Z'},month:'2026-12',today:'2026-12-10'});
 assert.equal(over.find(x=>x.id==='pace').tone,'warn');
 const ok=houseInsights({expenses:[exp('2026-12-02',10000)],preferences:{monthlyBudgetCents:100000},month:'2026-12',today:'2026-12-10'});
 assert.equal(ok.find(x=>x.id==='pace').tone,'good');
 const exceeded=houseInsights({expenses:[exp('2026-12-02',120000)],preferences:{monthlyBudgetCents:100000},month:'2026-12',today:'2026-12-10'});
 assert.equal(exceeded.find(x=>x.id==='pace').tone,'alert');
});

test('scadenze scadute e vicine, senza contare quelle già pagate',()=>{
 const b=[bill('2026-12-01',3000,{id:'old'}),bill('2026-12-25',7000,{id:'soon',name:'Internet'}),bill('2026-12-20',4000,{id:'paid'})];
 const e=[exp('2026-12-20',4000,{billId:'paid',dueDate:'2026-12-20'})];
 const r=houseInsights({expenses:e,bills:b,month:'2026-12',today:'2026-12-22'});
 assert.equal(r[0].id,'overdue','le scadute vengono per prime');
 assert.equal(r[0].view,'overdue');
 const soon=r.find(x=>x.id==='soon');
 assert.match(soon.title,/1 scadenza/);
 assert.match(soon.text,/Internet/);
});

test('limite di categoria superato',()=>{
 const r=houseInsights({expenses:[exp('2026-12-03',30000)],preferences:{categoryBudgetsCents:{'supermercato-alimentari':25000}},month:'2026-12',today:'2026-12-10',categoryName:()=>'Supermercato'});
 const c=r.find(x=>x.id==='cat-supermercato-alimentari');
 assert.equal(c.tone,'alert');
 assert.match(c.title,/Supermercato/);
});

test('spesa che torna ogni mese diventa una proposta di scadenza',()=>{
 const e=['2026-09-10','2026-10-10','2026-11-10','2026-12-10'].map(d=>exp(d,1299,{description:'Netflix'}));
 const r=recurringCandidates(e,[],'2026-12');
 assert.equal(r[0].name,'Netflix');
 assert.equal(r[0].months,4);
 assert.deepEqual(recurringCandidates(e,[bill('2026-12-30',1299,{name:'Netflix'})],'2026-12'),[],'già presente tra le scadenze');
});

test('categoria sopra il solito solo con storico e differenza rilevante',()=>{
 const e=[exp('2026-10-05',10000),exp('2026-11-05',10000),exp('2026-12-05',16000)];
 const r=categoriesAboveUsual(e,'2026-12');
 assert.equal(r[0].percent,60);
 assert.deepEqual(categoriesAboveUsual([exp('2026-12-05',16000)],'2026-12'),[],'senza storico nessun confronto');
});

test('promemoria backup dopo 30 giorni o se mai fatto',()=>{
 const e=Array.from({length:5},(_,i)=>exp('2026-12-0'+(i+1),100));
 const never=houseInsights({expenses:e,month:'2026-12',today:'2026-12-22',limit:9});
 assert.ok(never.some(x=>x.id==='backup'&&x.action==='export-json'));
 const recent=houseInsights({expenses:e,preferences:{lastBackupAt:'2026-12-15T10:00:00Z'},month:'2026-12',today:'2026-12-22',limit:9});
 assert.ok(!recent.some(x=>x.id==='backup'));
});

test('al massimo quattro consigli, ordinati per urgenza',()=>{
 const e=['2026-09-10','2026-10-10','2026-11-10','2026-12-10'].map(d=>exp(d,1299,{description:'Palestra'}));
 const b=[bill('2026-12-01',3000),bill('2026-12-24',7000,{name:'Gas'})];
 const r=houseInsights({expenses:e,bills:b,preferences:{monthlyBudgetCents:1000},month:'2026-12',today:'2026-12-22'});
 assert.ok(r.length<=4);
 const order={alert:0,warn:1,good:2,info:3};
 for(let i=1;i<r.length;i++)assert.ok(order[r[i-1].tone]<=order[r[i].tone]);
});

test('il pannello è nella dashboard, non usa la rete e il backup ricorda la data',()=>{
 const app=readFileSync(new URL('../assets/app.mjs',import.meta.url),'utf8');
 const ins=readFileSync(new URL('../assets/insights.mjs',import.meta.url),'utf8');
 assert.match(app,/insightsPanel\(month\)/);
 assert.match(app,/lastBackupAt:new Date\(\)\.toISOString\(\)/);
 assert.doesNotMatch(ins,/fetch\(|XMLHttpRequest|navigator\.sendBeacon/);
});
