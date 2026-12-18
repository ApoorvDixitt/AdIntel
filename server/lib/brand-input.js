// Turns one search chip (name, numeric page ID, Facebook page link, Ad Library link, fb.me link) into a lookup.
// Mirrors targetLabel() in the front end, which is the only place the original defines these input forms.
export function parseBrandInput(input) {
  const text = String(input || '').trim();
  if (!text) throw new Error('empty advertiser');
  if (/^\d{5,}$/.test(text)) return { kind: 'page_id', pageId: text, label: text };
  if (/^(https?:\/\/|(?:[\w-]+\.)*facebook\.com\/|fb\.me\/)/i.test(text)) {
    let url;
    try { url = new URL(/^https?:/i.test(text) ? text : 'https://' + text); } catch { throw new Error('unreadable link: ' + text); }
    const q = url.searchParams;
    if (q.get('view_all_page_id')) return { kind: 'page_id', pageId: q.get('view_all_page_id'), label: text };
    if (url.pathname.includes('/ads/library')) {
      if (q.get('id')) return { kind: 'ad_id', adId: q.get('id'), label: text };
      if (q.get('q')) return { kind: 'name', name: q.get('q'), label: text };
      throw new Error('Ad Library link has no page, ad ID or search term');
    }
    if (/(^|\.)facebook\.com$/i.test(url.hostname)) {
      if (q.get('id') && /profile\.php/.test(url.pathname)) return { kind: 'page_id', pageId: q.get('id'), label: text };
      const handle = decodeURIComponent(url.pathname.split('/').filter(Boolean)[0] || '');
      if (!handle) throw new Error('no page in link: ' + text);
      return { kind: 'name', name: handle, label: text, exactAlias: handle.toLowerCase() };
    }
    throw new Error('unsupported link: ' + text);
  }
  return { kind: 'name', name: text, label: text };
}
