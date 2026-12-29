'use strict';
// Separate transport/caching from the original page: never rewrite calculation code.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { criticalStyles } = require('./critical-styles');

function createPublicAssets(root) {
  const assets = new Map();
  const digest = data => crypto.createHash('sha256').update(data).digest('hex').slice(0, 20);
  function resource(data, type, cache) {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const item = { raw, type, cache, etag: 'W/"' + digest(raw) + '"' };
    if (/^(text\/|application\/javascript|image\/svg\+xml)/.test(type)) {
      item.br = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } });
      item.gzip = zlib.gzipSync(raw, { level: 6 });
    }
    return item;
  }
  function add(data, extension, type) {
    const name = '/assets/kh-' + digest(data) + '.' + extension;
    if (!assets.has(name)) assets.set(name, resource(data, type, 'public, max-age=31536000, immutable'));
    return name;
  }
  // Old cached HTML can still reference the previous stylesheet and PNG logo.
  // Retain those immutable URLs across the delivery/format migration.
  for (const item of JSON.parse(fs.readFileSync(path.join(root, 'public-asset-compat.json'), 'utf8'))) {
    add(Buffer.from(item.content, item.encoding), item.extension, item.type);
  }
  let html = fs.readFileSync(path.join(root, 'karpanel.html'), 'utf8');
  assets.set('/assets/panel-icon-v1.svg', resource(fs.readFileSync(path.join(root, 'panel-icon.svg')), 'image/svg+xml', 'public, max-age=86400'));
  // Local, silent clips. Videos support single byte ranges for seeking and iOS.
  for (const layout of ['wide','tall']) {
    for (const [ext, mime, file] of [['mp4','video/mp4',layout+'.mp4'],['webp','image/webp',layout+'-poster.webp']]) {
      const bytes = fs.readFileSync(path.join(root,'tour',file));
      assets.set('/assets/kh-tour-v1-'+layout+'.'+ext, resource(bytes,mime,'public, max-age=604800'));
    }
    for (const version of ['v2', '4k']) {
      const clip = fs.readFileSync(path.join(root,'tour',layout+'-'+version+'.mp4'));
      assets.set('/assets/kh-tour-'+version+'-'+layout+'.mp4', resource(clip,'video/mp4','public, max-age=604800'));
    }
    const poster = fs.readFileSync(path.join(root,'tour',layout+'-4k.webp'));
    assets.set('/assets/kh-tour-4k-'+layout+'.webp', resource(poster,'image/webp','public, max-age=604800'));
  }
  const preloadHeaders = [];
  // The member dashboard has its own assets and never runs inside this document.
  html = html.replace(/<style>([\s\S]*?)<\/style>/g, (tag,css) => {
    try {
      const critical = criticalStyles(html,css);
      const href = add(css,'css','text/css; charset=utf-8');
      return '<style data-kh-critical>'+critical+'</style>'
        +'<link id="kh-full-styles" rel="stylesheet" href="'+href+'" media="print" fetchpriority="low" onload="this.media=\'all\'">'
        +'<noscript><link rel="stylesheet" href="'+href+'"></noscript>';
    } catch (e) {
      console.error('Critical style fallback:',e.message);
      return tag;
    }
  });
  const bodyStart = html.indexOf('<body');
  const preload = [];
  // Classic defer scripts execute in document order, before DOMContentLoaded.
  // Head analytics and structured data remain inline and unchanged.
  html = html.replace(/<script>([\s\S]*?)<\/script>/g, (tag, js, offset) => {
    if (offset < bodyStart) return tag;
    const src = add(js, 'js', 'application/javascript; charset=utf-8');
    return '<script defer src="' + src + '"></script>';
  });
  // Decode only markup assets, after executable scripts have been removed.
  html = html.replace(/data:image\/(png|jpeg|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)/g, (_, subtype, bytes) => {
    const extension = subtype === 'svg+xml' ? 'svg' : subtype === 'jpeg' ? 'jpg' : subtype;
    return add(Buffer.from(bytes, 'base64'), extension, 'image/' + subtype);
  });
  const logo=html.match(/<img[^>]+fetchpriority="high"[^>]+src="([^"]+)"/);
  if(logo) {
    preload.push('<link rel="preload" as="image" href="'+logo[1]+'" fetchpriority="high">');
    preloadHeaders.push('<'+logo[1]+'>; rel=preload; as=image; fetchpriority=high');
  }
  html = html.replace('</head>', preload.join('\n') + '\n</head>');
  const home = resource(html, 'text/html; charset=utf-8', 'no-cache');
  // Discover rendering assets with response headers, before parsing the HTML.
  // Deferred application scripts use normal discovery instead of competing via preload.
  home.link = preloadHeaders.join(', ');
  const pages = new Map([['/', home]]);
  pages.set('/guvenlik', resource(fs.readFileSync(path.join(root, 'guvenlik.html')), 'text/html; charset=utf-8', 'public, max-age=300'));
  const aliases = new Map([['/index.html', '/']]);
  for (const slug of ['trendyol-komisyon-hesaplama', 'trendyol-maliyet-hesaplama', 'trendyol-net-kar-hesaplama', 'trendyol-stopaj-hesaplama', 'trendyolda-zarar-eden-urun-nasil-bulunur']) {
    const page = resource(fs.readFileSync(path.join(root, slug + '.html')), 'text/html; charset=utf-8', 'public, max-age=300');
    pages.set('/' + slug, page);
    aliases.set('/' + slug + '/', '/' + slug);
  }
  return function servePublic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const canonicalPath = aliases.get(pathname);
    if (canonicalPath) {
      const query = (req.url || '').match(/\?[^#\r\n]*/)?.[0] || '';
      res.writeHead(301, { Location: canonicalPath + query, 'Cache-Control': 'public, max-age=300' });
      res.end();
      return true;
    }
    const item = assets.get(pathname) || pages.get(pathname);
    if (!item) return false;
    const qualities = new Map((req.headers['accept-encoding'] || '').toLowerCase().split(',').map(part => {
      const [name, ...params] = part.trim().split(';');
      const q = params.find(p => p.trim().startsWith('q='));
      const value = q ? Number(q.trim().slice(2)) : 1;
      return [name, Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0];
    }));
    const quality = name => qualities.get(name) ?? qualities.get('*') ?? 0;
    const encoding = ['br', 'gzip'].filter(name => item[name] && quality(name) > 0).sort((a, b) => quality(b) - quality(a))[0];
    const data = encoding ? item[encoding] : item.raw;
    const headers = {
      'Content-Type': item.type, 'Cache-Control': item.cache,
      ETag: item.etag, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff'
    };
    if (item.link) headers.Link = item.link;
    if (encoding) headers['Content-Encoding'] = encoding;
    const matches = (req.headers['if-none-match'] || '').split(',').map(tag => tag.trim().replace(/^W\//, ''));
    if (matches.includes('*') || matches.includes(item.etag.replace(/^W\//, ''))) {
      res.writeHead(304, headers); res.end(); return true;
    }
    if (item.type==='video/mp4') {
      headers['Accept-Ranges']='bytes';
      const range=req.headers.range;
      // Revalidation above uses a weak ETag, which cannot be used as a strong If-Range validator.
      const part=req.method==='GET' && !req.headers['if-range'] && /^bytes=(\d*)-(\d*)$/i.exec(range||'');
      if (part && (part[1] || part[2])) {
        const start=part[1]?Number(part[1]):Math.max(0,data.length-Number(part[2]));
        const end=part[1] && part[2]?Math.min(Number(part[2]),data.length-1):data.length-1;
        if (!Number.isSafeInteger(start) || start>end) {
          res.writeHead(416,{...headers,'Content-Range':'bytes */'+data.length,'Content-Length':0});
          res.end();return true;
        }
        res.writeHead(206,{...headers,'Content-Range':'bytes '+start+'-'+end+'/'+data.length,'Content-Length':end-start+1});
        res.end(data.subarray(start,end+1));return true;
      }
    }
    headers['Content-Length'] = data.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : data);
    return true;
  };
}
module.exports = { createPublicAssets };

