// Il punto di Oiko: consigli calcolati solo sul dispositivo, a partire dai dati registrati.
// Nessuna rete, nessuna IA esterna: funzioni pure, verificabili con i test.
import {isoToday,monthShift,monthlyTotal,categoryTotals,daysUntilDue,openBillOccurrences,estimatedYearly,euro,displayDate,isIsoDate} from './logic.mjs';

const ORDER={alert:0,warn:1,good:2,info:3};
const daysInMonth=month=>{const [y,m]=month.split('-').map(Number);return new Date(y,m,0).getDate();};

/** Stima di fine mese: ritmo giornaliero delle spese registrate + scadenze ancora aperte nel mese. */
export function monthEndEstimate(expenses,bills,month,today=isoToday()){
 if(today.slice(0,7)!==month)return null;
 const day=Number(today.slice(8)),total=daysInMonth(month);
 const spent=monthlyTotal(expenses.filter(e=>!e.billId),month);
 const billsPaid=monthlyTotal(expenses.filter(e=>e.billId),month);
 const open=openBillOccurrences(bills,expenses).filter(b=>b.nextDue.slice(0,7)===month&&b.nextDue>=today).reduce((s,b)=>s+b.amountCents,0);
 const projectedFree=day>0?Math.round(spent/day*total):spent;
 return {day,total,spentCents:spent+billsPaid,estimateCents:projectedFree+billsPaid+open,openBillsCents:open};
}

const norm=s=>String(s||'').toLowerCase().replace(/\(esempio\)/g,'').replace(/[0-9/.\-–—]+/g,' ').replace(/\s+/g,' ').trim();

/** Spese senza scadenza che tornano in almeno 3 degli ultimi 4 mesi. */
export function recurringCandidates(expenses,bills,month){
 const months=new Set([0,-1,-2,-3].map(i=>monthShift(month,i)));
 const billNames=new Set(bills.map(b=>norm(b.name)).filter(Boolean));
 const seen=new Map();
 for(const e of expenses){
  if(e.billId||!months.has(e.date.slice(0,7)))continue;
  const key=norm(e.description);if(key.length<3||billNames.has(key))continue;
  const item=seen.get(key)||{name:String(e.description||'').replace(/\s*\(esempio\)/i,'').trim(),months:new Set(),cents:0,count:0};
  item.months.add(e.date.slice(0,7));item.cents+=e.amountCents;item.count++;seen.set(key,item);
 }
 return [...seen.values()].filter(x=>x.months.size>=3).map(x=>({name:x.name,months:x.months.size,averageCents:Math.round(x.cents/x.count)})).sort((a,b)=>b.months-a.months||b.averageCents-a.averageCents);
}

/** Categorie sopra la media degli ultimi tre mesi con spese. */
export function categoriesAboveUsual(expenses,month){
 const now=categoryTotals(expenses,month),history=[1,2,3].map(i=>categoryTotals(expenses,monthShift(month,-i))).filter(t=>Object.keys(t).length);
 if(history.length<2)return [];
 const out=[];
 for(const [cat,cents] of Object.entries(now)){
  const avg=Math.round(history.reduce((s,t)=>s+(t[cat]||0),0)/history.length);
  if(avg>0&&cents>=avg*1.25&&cents-avg>=2000)out.push({categoryId:cat,cents,averageCents:avg,percent:Math.round((cents-avg)*100/avg)});
 }
 return out.sort((a,b)=>(b.cents-b.averageCents)-(a.cents-a.averageCents));
}

/**
 * Restituisce al massimo `limit` consigli ordinati per urgenza.
 * Ogni consiglio: {id, tone:'alert'|'warn'|'good'|'info', title, text, action?, actionLabel?, view?}
 */
export function houseInsights({expenses=[],bills=[],preferences={},month,today=isoToday(),categoryName=id=>id,limit=4}){
 const out=[];
 if(!expenses.length&&!bills.length){
  out.push({id:'start',tone:'info',title:'Inizia dalla prima spesa',text:'Registra una spesa o una bolletta: da qui Oiko ti dirà come va il mese, cosa scade e dove puoi risparmiare.',action:'add-expense',actionLabel:'Registra una spesa'});
  return out;
 }
 const open=openBillOccurrences(bills,expenses);
 const overdue=open.filter(b=>isIsoDate(b.nextDue)&&b.nextDue<today);
 if(overdue.length){const cents=overdue.reduce((s,b)=>s+b.amountCents,0);
  out.push({id:'overdue',tone:'alert',title:overdue.length===1?`${overdue[0].name||'Una scadenza'} è scaduta`:`${overdue.length} scadenze sono scadute`,text:`${euro(cents)} ancora da segnare come pagati. Se li hai già pagati, registrali: i conti del mese tornano giusti.`,action:'go-deadline-filter',view:'overdue',actionLabel:'Vedi le scadute'});}
 const soon=open.filter(b=>isIsoDate(b.nextDue)&&b.nextDue>=today&&daysUntilDue(b.nextDue,today)<=7).sort((a,b)=>a.nextDue.localeCompare(b.nextDue));
 if(soon.length){const cents=soon.reduce((s,b)=>s+b.amountCents,0),first=soon[0],d=daysUntilDue(first.nextDue,today);
  out.push({id:'soon',tone:'warn',title:`${soon.length===1?'1 scadenza':soon.length+' scadenze'} entro 7 giorni`,text:`${euro(cents)} in tutto. La prima: ${first.name||'scadenza'}, ${d===0?'oggi':d===1?'domani':'il '+displayDate(first.nextDue)}.`,action:'go-deadline-filter',view:'7',actionLabel:'Controlla'});}

 const budget=preferences.monthlyBudgetCents||0,est=monthEndEstimate(expenses,bills,month,today);
 if(est&&est.spentCents>0&&est.day>=3){
  if(budget){
   const diff=budget-est.estimateCents;
   if(est.spentCents>budget)out.push({id:'pace',tone:'alert',title:'Budget del mese superato',text:`Hai speso ${euro(est.spentCents)} su ${euro(budget)}. Mancano ${est.total-est.day} giorni alla fine del mese.`,action:'go-expenses',actionLabel:'Vedi le spese'});
   else if(diff<0)out.push({id:'pace',tone:'warn',title:`A questo ritmo chiudi il mese a circa ${euro(est.estimateCents)}`,text:`Sono ${euro(-diff)} oltre il budget di ${euro(budget)}. La stima somma il ritmo delle spese di questi ${est.day} giorni e le scadenze ancora aperte.`,action:'go-expenses',actionLabel:'Vedi le spese'});
   else out.push({id:'pace',tone:'good',title:`Sei nel budget: chiudi il mese intorno a ${euro(est.estimateCents)}`,text:`Ti restano circa ${euro(diff)} rispetto al budget di ${euro(budget)}. Stima sul ritmo di questi ${est.day} giorni più le scadenze aperte.`});
  }else if(est.day>=7)out.push({id:'pace',tone:'info',title:`Stima di fine mese: circa ${euro(est.estimateCents)}`,text:'Imposta un budget mensile e Oiko ti avvisa in tempo se stai andando oltre.',action:'go-settings',actionLabel:'Imposta il budget'});
 }

 const limits=preferences.categoryBudgetsCents||{},totals=categoryTotals(expenses,month);
 for(const [cat,limit] of Object.entries(limits)){
  if(!(limit>0))continue;const spent=totals[cat]||0;
  if(spent>limit)out.push({id:'cat-'+cat,tone:'alert',title:`${categoryName(cat)}: limite superato`,text:`${euro(spent)} su ${euro(limit)}, cioè ${euro(spent-limit)} in più.`,action:'go-report',actionLabel:'Apri il report'});
  else if(est&&est.day>=5){const projected=Math.round(spent/est.day*est.total);
   if(spent>=limit*.6&&projected>limit)out.push({id:'cat-'+cat,tone:'warn',title:`${categoryName(cat)}: rischi di superare il limite`,text:`Già ${euro(spent)} su ${euro(limit)}; a questo ritmo arrivi a circa ${euro(projected)}.`,action:'go-report',actionLabel:'Apri il report'});}
 }

 const above=categoriesAboveUsual(expenses,month)[0];
 if(above&&!out.some(x=>x.id==='cat-'+above.categoryId))out.push({id:'usual',tone:'info',title:`${categoryName(above.categoryId)} più del solito`,text:`${euro(above.cents)} questo mese contro una media di ${euro(above.averageCents)} (+${above.percent}%).`,action:'go-report',actionLabel:'Confronta'});

 const rec=recurringCandidates(expenses,bills,month)[0];
 if(rec)out.push({id:'recurring',tone:'info',title:`«${rec.name}» torna quasi ogni mese`,text:`L'hai registrata in ${rec.months} degli ultimi 4 mesi, in media ${euro(rec.averageCents)}. Aggiungila alle scadenze: Oiko te la ricorda e la conta nelle previsioni.`,action:'add-bill',actionLabel:'Aggiungi scadenza'});

 const items=expenses.length+bills.length,last=preferences.lastBackupAt?Date.parse(preferences.lastBackupAt):NaN;
 const ageDays=Number.isFinite(last)?Math.floor((Date.parse(today+'T12:00:00')-last)/86400000):Infinity;
 if(items>=5&&ageDays>30)out.push({id:'backup',tone:'warn',title:Number.isFinite(last)?`Ultima copia di sicurezza ${ageDays} giorni fa`:'Fai una copia di sicurezza',text:'I dati di Oiko stanno solo su questo dispositivo. Scarica il backup e conservalo in un posto sicuro.',action:'export-json',actionLabel:'Scarica il backup'});

 const yearly=bills.reduce((s,b)=>s+estimatedYearly(b),0);
 if(yearly>0)out.push({id:'yearly',tone:'info',title:`Le spese fisse valgono ${euro(yearly)} l'anno`,text:`In media ${euro(Math.round(yearly/12))} al mese tra bollette, abbonamenti e altre scadenze ricorrenti.`,action:'go-forecast',actionLabel:'Previsione 6 mesi'});

 return out.sort((a,b)=>ORDER[a.tone]-ORDER[b.tone]).slice(0,limit);
}
