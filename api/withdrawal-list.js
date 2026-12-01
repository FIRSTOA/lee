// 반출 기기 '목록' — 로그인한 사람만 (2026-11-30)
//
//   GET /api/withdrawal-list     헤더 Authorization: Bearer <출입증>
//     → { ok, total, rows:[ { company, serial, asset, model, region, who, … } ] }
//
//   왜 집계(/api/withdrawal-stats)와 나눴나:
//     집계는 숫자만 돌려주고 로그인이 없다 — 주간보고(report.html)가 그걸 쓰기 때문이다.
//     이 창구는 거래처·시리얼·자산번호까지 돌려주므로 로그인한 사람에게만 준다.
//
//   요청자 이름은 집계와 같은 규칙으로 거른다 —
//     영업팀(전략영업)이 요청한 건은 건수만 남기고 이름은 지운다 (사용자 지시 2026-11-30).

const { requireAuth } = require('./_auth.js');

const BO_URL = 'https://first-as-search.vercel.app/api/withdrawal-list';
const TOKEN = (process.env.BO_LOOKUP_TOKEN || '').trim();

const HR_URL = 'https://okwhgofnketyqfoaylkx.supabase.co';
const HR_KEY = 'sb_publishable_UkhjLRJ7bLBemr2wHjZTzw_iQVJrc5z';
const OUR_DEPTS = ['CS', 'CSS', '운영지원'];

const norm = (s) => String(s == null ? '' : s).replace(/\s/g, '').trim();

async function loadOurNames() {
  try {
    const r = await fetch(HR_URL + '/rest/v1/directory_employees?select=name,department&status=eq.%EC%9E%AC%EC%A7%81&limit=500',
      { headers: { apikey: HR_KEY, Authorization: 'Bearer ' + HR_KEY } });
    if (!r.ok) return null;
    const rows = await r.json();
    if (!Array.isArray(rows)) return null;
    const set = new Set();
    rows.forEach((x) => {
      if (OUR_DEPTS.indexOf(String(x.department || '').trim()) >= 0) set.add(norm(x.name));
    });
    return set.size ? set : null;
  } catch (e) { return null; }
}

function keepOurs(raw, ours) {
  const v = String(raw == null ? '' : raw).trim();
  if (!v) return '';
  if (!ours) return v;
  const parts = v.split(/[\/,·]/).map((s) => s.trim()).filter(Boolean);
  const keep = parts.filter((p) => ours.has(norm(p)));
  return keep.length ? keep.join(' · ') : '';
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const me = requireAuth(req);
  if (!me) {
    res.status(401).json({ ok: false, error: '로그인이 필요합니다.' });
    return;
  }
  if (!TOKEN) {
    res.status(503).json({ ok: false, error: '반출 기록 연결 설정이 없습니다 (BO_LOOKUP_TOKEN).' });
    return;
  }

  try {
    const [r, ours] = await Promise.all([
      fetch(BO_URL, { headers: { 'x-lookup-token': TOKEN }, redirect: 'follow' }),
      loadOurNames(),
    ]);
    const text = await r.text();
    if (!r.ok) {
      res.status(r.status).send(text);
      return;
    }
    let j = null;
    try { j = JSON.parse(text); } catch (e) { j = null; }
    if (!j || !Array.isArray(j.rows)) {
      res.status(502).json({ ok: false, error: '반출 목록을 읽지 못했습니다.' });
      return;
    }
    j.rows.forEach((x) => { x.who = keepOurs(x.who, ours); });
    j.hrOk = !!ours;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(200).json(j);
  } catch (e) {
    res.status(502).json({ ok: false, error: '반출 목록 조회 실패: ' + String(e && e.message ? e.message : e) });
  }
};
