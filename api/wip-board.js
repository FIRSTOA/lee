// 오버홀 '작업 현황' 판 — 로그인 없이 볼 수 있는 공개 조회 (2026-11-30)
//
//   GET /api/wip-board
//     → { ok, now, ing:[…], doneToday, rooms:{ count:{…}, rows:[…] } }
//
//   통계 대시보드 머리말의 [🔧 작업 현황] 버튼이 쓴다.
//
//   ★ 내보내는 것
//       모델 · 자산번호 · 수리실 · 담당자 이름 · 시작 시각 · 입고 사유 · 구분
//   ★ 내보내지 않는 것
//       입고처(거래처) · 시리얼 · 메모 · 백오피스 연동 오류 내용
//       거래처는 고객 정보라 로그인 없는 화면에 올리지 않는다.
//       직원 이름은 지금도 통계 표에 나오므로 같은 수준으로 본다.
//
//   ※ 작업 기록 표(overhaul_wip)는 RLS 로 잠겨 있어 브라우저가 직접 못 읽는다.
//      이 서버가 service 열쇠로 읽어서 '보여도 되는 값만' 추려 내보낸다.

const OH_URL = 'https://ilppbxhigxnelbnuxwyt.supabase.co';
const OH_KEY = (process.env.OH_SUPA_KEY || '').trim();

const BO_URL = 'https://first-as-search.vercel.app/api/overhaul-stock';
const BO_TOKEN = (process.env.BO_STOCK_TOKEN || '').trim();

const S = (v) => String(v == null ? '' : v).trim();

// 한국시간으로 '오늘 0시'를 ISO 로 (완료 건수를 하루 단위로 세려고)
function kstTodayStart() {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const y = kst.getUTCFullYear(), m = kst.getUTCMonth(), d = kst.getUTCDate();
  return new Date(Date.UTC(y, m, d) - 9 * 3600 * 1000).toISOString();
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (!OH_KEY) {
    res.status(500).json({ ok: false, error: '작업 기록 설정이 없습니다 (OH_SUPA_KEY).' });
    return;
  }
  const H = { apikey: OH_KEY, Authorization: 'Bearer ' + OH_KEY };
  const since = kstTodayStart();

  try {
    const cols = 'id,asset_no,model,reason,room,room_etc,started_name,started_dept,started_at';
    const [ingRes, doneRes, roomRes] = await Promise.all([
      // 작업 중 — 오래 걸린 것부터 보여 주려고 시작 시각 오름차순
      fetch(OH_URL + '/rest/v1/overhaul_wip?select=' + cols
            + '&state=eq.ing&order=started_at.asc&limit=200', { headers: H }),
      // 오늘 끝낸 것
      fetch(OH_URL + '/rest/v1/overhaul_wip?select=id,asset_no,model,room,done_name,done_at'
            + '&state=eq.done&done_at=gte.' + encodeURIComponent(since)
            + '&order=done_at.desc&limit=100', { headers: H }),
      // 백오피스 수리실·PM 대기실 재고 (연결이 안 돼도 판은 뜨게 한다)
      BO_TOKEN
        ? fetch(BO_URL, { headers: { 'x-overhaul-token': BO_TOKEN } }).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!ingRes.ok) {
      const t = await ingRes.text();
      res.status(502).json({ ok: false, error: '작업 기록을 읽지 못했습니다: ' + t.slice(0, 160) });
      return;
    }
    const ingRaw = await ingRes.json();
    const doneRaw = doneRes && doneRes.ok ? await doneRes.json() : [];

    const ing = (Array.isArray(ingRaw) ? ingRaw : []).map((r) => ({
      id: S(r.id),
      asset: S(r.asset_no),
      model: S(r.model),
      reason: S(r.reason),
      room: S(r.room) === '기타' ? ('기타 · ' + S(r.room_etc)) : S(r.room),
      who: S(r.started_name),
      dept: S(r.started_dept),
      at: S(r.started_at),
    }));

    const done = (Array.isArray(doneRaw) ? doneRaw : []).map((r) => ({
      asset: S(r.asset_no), model: S(r.model), room: S(r.room),
      who: S(r.done_name), at: S(r.done_at),
    }));

    let rooms = null;
    if (roomRes && roomRes.ok) {
      const j = await roomRes.json().catch(() => null);
      if (j && j.ok) rooms = { count: j.count || {}, rows: j.rows || [] };
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    // 현장에서 자주 들여다볼 화면이라 잠깐만 묶어 둔다
    res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=60');
    res.status(200).json({
      ok: true,
      now: new Date().toISOString(),
      ing: ing,
      done: done,
      doneToday: done.length,
      rooms: rooms,
    });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, error: '작업 현황을 가져오지 못했습니다: ' + String(e && e.message ? e.message : e) });
  }
};
