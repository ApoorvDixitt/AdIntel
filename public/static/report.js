// The report always uses the complete run. Library filters and replay do not change its evidence.
function renderCreativeReport() {
  const report = document.querySelector('#creativeReport');
  const analysed = [...S.rows.values()].filter(row => !row.error);
  const total = S.ads.size;
  const n = analysed.length;
  const brands = [...new Set(analysed.map(row => row.brand).filter(Boolean))];
  const title = brands.length === 1 ? brands[0] + ' creative strategy' : 'Creative strategy report';
  const number = value => value.toLocaleString();
  const share = value => Math.round(100 * value / n) + '%';
  const ranked = key => countsOf(analysed, key);
  const leading = key => ranked(key)[0];
  const label = key => nice(key).toLowerCase();
  const source = id => 'https://www.facebook.com/ads/library/?id=' + encodeURIComponent(id);
  const heading = '<header class="report-head"><div><span class="source-label">Search report</span><h2 id="reportHeading">' + esc(title) + '</h2></div><span class="coverage">' + number(n) + ' of ' + number(total) + ' ads analysed</span></header>';
  report.hidden = false;
  if (!n) {
    report.innerHTML = heading + '<p class="report-empty">No completed ad judgments are available for this run.</p>';
    return;
  }
  const offer = leading('offer_type'), cta = leading('cta_ask'), hook = leading('hook_type');
  const conclusions = [];
  if (hook) conclusions.push('Outskill classified ' + number(hook[1]) + ' of ' + number(n) + ' openings as “' + label(hook[0]) + '”.');
  if (offer && cta) {
    const both = analysed.filter(r => r.offer_type === offer[0] && r.cta_ask === cta[0]).length;
    if (both) conclusions.push(number(both) + (both === 1 ? ' ad pairs' : ' ads pair') + ' “' + label(offer[0]) + '” messaging with a “' + label(cta[0]) + '” call to action.');
  }
  const proofSignals = Object.entries(TAGS).map(([key,name]) => [name,analysed.filter(row => row['tag_'+key] >= .6).length]).filter(([,count])=>count).sort((a,b)=>b[1]-a[1]);
  const groups = new Map();
  for (const row of analysed) {
    const ad = S.ads.get(row.ad_id);
    const copy = (ad?.body || ad?.headline || '').trim();
    if (!copy) continue;
    const key = copy.toLowerCase().replace(/\s+/g, ' ');
    const group = groups.get(key) || {copy, row, count:0};
    group.count++; groups.set(key, group);
  }
  const messages = [...groups.values()].sort((a,b) => b.count-a.count);
  const withCopy = messages.reduce((sum,m)=>sum+m.count,0);
  if (messages[0]?.count > 1) conclusions.push('The most repeated copy appears in ' + number(messages[0].count) + ' ads. Across ' + number(withCopy) + ' ads with copy, there are ' + number(messages.length) + ' distinct messages.');
  const dimensions = [['hook_type','Opening hooks'],['offer_type','Offers'],['cta_ask','Calls to action'],['creative_format','Creative formats'],['awareness_stage','Audience awareness'],['driver','Buying motivations']];
  const charts = dimensions.map(([key,title]) => {
    const entries = ranked(key);
    const bars = entries.map(([name,count])=>'<li><span>'+esc(nice(name))+'</span><b>'+number(count)+' · '+share(count)+'</b><i><em style="width:'+share(count)+'"></em></i></li>').join('');
    return '<section class="report-dimension"><h3>'+title+'</h3>'+(bars ? '<ul>'+bars+'</ul>' : '<p>Unclassified</p>')+'</section>';
  }).join('');
  const checked = analysed.filter(r=>typeof r.mismatch === 'boolean' && !r.lp_homepage && r.lp_status === 'ok');
  const mismatch = checked.filter(r=>r.mismatch).length;
  const catalog = analysed.filter(r=>r.lp_status==='catalog').length;
  const review = analysed.filter(r=>r.needs_review || needsHuman(r).length).length;
  const evidence = messages.slice(0,3).map(({copy,row,count}) => '<article><small>'+number(count)+(count===1?' ad':' ads')+' · '+esc(row.brand || 'Advertiser')+'</small><blockquote>'+esc(copy.length>240?copy.slice(0,237)+'…':copy)+'</blockquote><a href="'+source(row.ad_id)+'" target="_blank" rel="noopener">View source ad ↗</a></article>').join('');
  const signals = proofSignals.length ? '<div class="report-signals"><h3>Messaging signals</h3><div>' + proofSignals.map(([name,count])=>'<span>'+esc(name)+' <b>'+number(count)+' / '+number(n)+'</b></span>').join('') + '</div></div>' : '';
  const checks = checked.length ? number(mismatch)+' of '+number(checked.length)+' comparable landing pages differed from the ad’s offer.' : 'No comparable landing pages were available for an offer-match judgment.';
  report.innerHTML = heading + '<div class="report-readout"><h3>What the ads tell us</h3><p>'+esc(conclusions.join(' ') || 'See the observed patterns below.')+'</p></div><div class="report-charts">'+charts+'</div>'
    + signals + (evidence?'<section class="report-evidence"><h3>Messages in the ads</h3><div>'+evidence+'</div></section>':'')
    + '<section class="report-checks"><h3>Coverage and review</h3><p>'+esc(checks)+(catalog?' '+number(catalog)+' catalog ads had product-specific destinations.':'')+' '+number(review)+' of '+number(n)+' analysed ads had at least one judgment flagged for review. Percentages use all analysed ads. Creative frequency measures usage in this search, not sales or conversion performance.</p></section>';
}
