const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&Date.parse(s)<Date.now()+86400000
export function verified(card,data,day){
  if(!data || String(card.id)!==String(data.tcgplayer_id) || !/^pi_\d+$/.test(data.pokeinvest_id) ||
     !/^https:\/\/www\.pokeinvest\.io\/card\//.test(data.page_url)||data.currency!=='USD')return
  const p=data.population
  if(!p || !Number.isSafeInteger(p.psa_10)||!Number.isSafeInteger(p.psa_total)||p.psa_10<0||p.psa_total<=0||p.psa_10>p.psa_total||!date(p.psa_last_updated))return
  const sale=n=>data.graded?.find(s=>s.grader==='PSA'&&String(s.grade)===n&&s.basis==='median'&&s.sales>=3&&
    Number.isFinite(s.median_usd)&&s.median_usd>0&&s.median_usd<1e7&&date(s.newest_sale?.date))
  const a=sale('9'),b=sale('10')
  if(!a||!b)return
  return {nine:a.median_usd,ten:b.median_usd,gems:p.psa_10,total:p.psa_total,
    date:day,url:data.page_url,provider:'PokeInvest',pi:data.pokeinvest_id,
    popDate:p.psa_last_updated,nineDate:a.newest_sale.date,tenDate:b.newest_sale.date,
    nineSales:a.sales,tenSales:b.sales}
}
export function pairedHistory(id,row,data){
  if(!row.pi||!data||row.pi!==data.pokeinvest_id||String(id)!==String(data.tcgplayer_id)||data.currency!=='USD')return []
  const extract=label=>new Map((data.grades?.[label]||[]).filter(p=>date(p.date)&&p.basis==='median'&&p.sales>=3&&Number.isFinite(p.price_usd)&&p.price_usd>0&&p.price_usd<1e7).map(p=>[p.date,p.price_usd]))
  const nine=extract('PSA 9'),ten=extract('PSA 10')
  return [...nine].filter(([day])=>ten.has(day)&&day<row.date).map(([day,v])=>[day,v,ten.get(day)]).sort((a,b)=>a[0].localeCompare(b[0])).slice(-260)
}
export function mergeHistory(row,additions=[]){
  const points=new Map([...additions,...(row.history||[]),[row.date,row.nine,row.ten]].map(p=>[p[0],p]))
  return [...points.values()].sort((a,b)=>a[0].localeCompare(b[0])).slice(-365)
}
