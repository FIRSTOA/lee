// =============================================================================
// /api/part-removal — 부품 취외 (2026-12-07)
//
//   GET  /api/part-removal?scope=open|all|ids     목록 · 미복구 기기 id
//   POST /api/part-removal { action:'add', ... }  취외 등록
//   POST /api/part-removal { action:'mark', ... } 주문 등록 · 복구 등록 · 복구 불가
//
//   모두 로그인(출입증) 필요. 거래처명·시리얼이 들어 있어 로그인한 사람에게만 준다.
//
//   왜 서버를 거치나:
//     백오피스 토큰이 브라우저로 나가면 안 된다. 토큰은 서버에만 둔다.
//     /api/wip 가 쓰는 BO_STOCK_TOKEN 을 그대로 쓴다 — 새 환경변수가 필요 없다.
// =============================================================================
const { requireAuth } = require('./_auth.js');

const BO_URL = 'https://first-as-search.vercel.app/api/part-removal';
const BO_TOKEN = (process.env.BO_STOCK_TOKEN || '').trim();

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const me = requireAuth(req);
  if (!me) {
    res.status(401).json({ ok: false, error: '로그인이 필요합니다.' });
    return;
  }
  if (!BO_TOKEN) {
    res.status(503).json({ ok: false, error: '백오피스 연결 설정이 없습니다 (BO_STOCK_TOKEN).' });
    return;
  }

  try {
    let url = BO_URL;
    const init = { headers: { 'x-overhaul-token': BO_TOKEN }, redirect: 'follow' };

    if (req.method === 'GET') {
      const q = String(req.url || '').split('?')[1] || '';
      if (q) url += '?' + q;
    } else if (req.method === 'POST') {
      // 누가 눌렀는지는 서버가 출입증에서 가져다 넣는다 — 브라우저가 보낸 이름은 믿지 않는다
      let body = req.body || {};
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
      if (!body || typeof body !== 'object') body = {};
      const who = String(me.name || me.sub || '').trim();
      init.method = 'POST';
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(Object.assign({}, body, { by: who || body.by || '' }));
    } else {
      res.status(405).json({ ok: false, error: 'GET 또는 POST 만 받습니다.' });
      return;
    }

    const r = await fetch(url, init);
    const text = await r.text();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(r.status).send(text);
  } catch (e) {
    res.status(502).json({
      ok: false,
      error: '부품 취외 창구 연결 실패: ' + String(e && e.message ? e.message : e),
    });
  }
};
