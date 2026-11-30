// 반출 기기 통계 — 백오피스 집계 창구로 넘겨서 받아온다. (2026-11-27)
//
//   GET /api/withdrawal-stats
//     → { ok:true, total:161, rows:[ { region, fault, category, model, ym } ] }
//
//   돌려받는 것은 '세는 데 필요한 값'뿐이다.
//   거래처명·시리얼·자산번호·사유 원문은 백오피스가 아예 내보내지 않는다
//   (사유 원문에는 이메일·청구 메모 같은 것이 섞여 있다).
//
//   집계 기준 (사용자 확정 2026-11-27):
//     · 고장 반출 = 사유에 '기기고장'이 들어간 건
//     · 지역      = 강원도→수도권E, 강남→수도권C, 안 적은 것→미지정
//     · 기종      = 칼러/컬러 같은 표기 흔들림을 맞춰 묶음

const BO_URL = 'https://first-as-search.vercel.app/api/withdrawal-stats';
const TOKEN = (process.env.BO_LOOKUP_TOKEN || '').trim();

// 인사DB(조직도) — 요청자가 우리 쪽 사람인지 가린다 (통계 화면들이 쓰는 것과 같은 공개 열쇠)
const HR_URL = 'https://okwhgofnketyqfoaylkx.supabase.co';
const HR_KEY = 'sb_publishable_UkhjLRJ7bLBemr2wHjZTzw_iQVJrc5z';
const OUR_DEPTS = ['CS', 'CSS', '운영지원'];

const norm = (s) => String(s == null ? '' : s).replace(/\s/g, '').trim();

// 우리 쪽(CS·CSS·운영지원) 재직자 이름 모음.
//   영업팀(전략영업)이 요청한 건은 건수는 지역에 그대로 넣되 이름은 내보내지 않는다
//   — 화면에 '담당자 미지정'으로 나온다 (사용자 지시 2026-11-30).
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

// '홍대경/박진영' 처럼 여럿이 적힌 칸도 있다 — 우리 쪽 사람만 남긴다.
//   아무도 안 남으면 빈 값으로 두고, 화면이 '담당자 미지정'으로 보여 준다.
function keepOurs(raw, ours) {
  const v = String(raw == null ? '' : raw).trim();
  if (!v) return '';
  if (!ours) return v;                     // 인사DB를 못 읽었으면 적힌 그대로 둔다
  const parts = v.split(/[\/,·]/).map((s) => s.trim()).filter(Boolean);
  const keep = parts.filter((p) => ours.has(norm(p)));
  return keep.length ? keep.join(' · ') : '';
}

module.exports = async (req, res) => {
  if (!TOKEN) {
    res.status(503).json({ error: '반출 기록 연결 설정이 없습니다 (BO_LOOKUP_TOKEN).' });
    return;
  }
  try {
    const [r, ours] = await Promise.all([
      fetch(BO_URL, { headers: { 'x-lookup-token': TOKEN }, redirect: 'follow' }),
      loadOurNames(),
    ]);
    const text = await r.text();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    // 반출은 하루 몇 건씩 늘어난다 — 잠깐만 묶어 둔다
    if (r.ok) res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=600');
    else res.setHeader('Cache-Control', 'no-store');

    if (!r.ok) { res.status(r.status).send(text); return; }

    // 요청자 이름 거르기 — 영업팀 이름은 여기서 지워서 내보낸다.
    let j = null;
    try { j = JSON.parse(text); } catch (e) { j = null; }
    if (!j || !Array.isArray(j.rows)) { res.status(r.status).send(text); return; }
    j.rows.forEach((x) => { x.who = keepOurs(x.who, ours); });
    j.hrOk = !!ours;        // 인사DB를 못 읽었으면 화면이 그 사실을 알 수 있게
    res.status(200).json(j);
  } catch (e) {
    res.status(502).json({ error: '반출 기록 조회 실패: ' + String(e && e.message ? e.message : e) });
  }
};
