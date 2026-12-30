// 콘솔(북마크 운영 콘솔 → 다른 앱 → 멜로디스냅 → 웹)과 이어지는 곳: 사용 통계, 공지 띠, 배너 켜고 끄기
const IS_LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const CONSOLE_BASE = (IS_LOCAL ? 'http://localhost:8787' : 'https://modubookmark.com') + '/v1/apps/melody';
const CLIENT = 'web';

function postConsole(path, body) {
    return fetch(`${CONSOLE_BASE}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client: CLIENT, ...body }),
        keepalive: true,
    });
}

/**
 * 사용 통계: 그날 처음 한 일의 이름만 보낸다. 노래 제목, 검색어, 링크는 보내지 않는다.
 * 브라우저는 여기서 만든 아무 뜻 없는 번호로만 구분한다. 이름은 서버 melodyUsage.ts 의 FEATURES 와 같게.
 */
const USAGE_KEY = 'webapp_usage';
const usageDay = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); // 서버와 같은 한국 날짜
const usageDevice = isIOS ? 'ios' : /Android/i.test(navigator.userAgent) ? 'android' : 'pc';
// 바로 다른 브라우저로 넘어가는 방문과 자동 프로그램은 세지 않는다
const USAGE_OFF = window.IN_APP_AUTO || navigator.webdriver || /bot|crawl|spider|lighthouse/i.test(navigator.userAgent);

const usageLoading = (async () => {
    try {
        const saved = JSON.parse(localStorage.getItem(USAGE_KEY));
        if (saved && saved.id) return saved;
    } catch (e) {}
    // 전에 쓴 흔적(설정, 최근 검색, 담은 노래, 찾은 기록)이 하나도 없으면 처음 온 사람이다
    const used = Object.keys(localStorage).some(k => k.startsWith('webapp_'))
        || (await getAllItems()).length > 0 || (await getHistory()).length > 0;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => (n % 36).toString(36)).join('');
    return { id, fresh: !used, day: '', sent: [] };
})().catch(() => null); // 저장이 막힌 브라우저는 올 때마다 새 사람이 되므로 세지 않는다

const usageWaiting = new Set();
let usageTimer = null;
let usageSending = false;

async function sendUsage() {
    usageTimer = null;
    const state = await usageLoading;
    if (!state || usageSending || !usageWaiting.size) return;
    const day = usageDay();
    if (state.day !== day) Object.assign(state, { day, sent: [] });
    const names = [...usageWaiting].filter(n => !state.sent.includes(n));
    usageWaiting.clear();
    if (!names.length) return;
    usageSending = true;
    try {
        localStorage.setItem(USAGE_KEY, JSON.stringify(state)); // 저장이 안 되면 보내지도 않는다
        const res = await postConsole('usage', { id: state.id, version: usageDevice, fresh: state.fresh, names });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        state.sent.push(...names);
        localStorage.setItem(USAGE_KEY, JSON.stringify(state));
    } catch (e) {
        names.forEach(n => usageWaiting.add(n)); // 다음에 무언가 할 때 함께 다시 보낸다
    } finally {
        usageSending = false;
    }
}

function noteUse(name) {
    if (USAGE_OFF) return;
    usageWaiting.add(name);
    usageTimer ??= setTimeout(sendUsage, 1500);
}

/** 노래 찾기 횟수. 한 번 누른 것은 찾음(ok), 못 찾음(fail), 중지(stop) 가운데 하나로만 센다 */
let findOpen = false;
function countFind(name) {
    if (USAGE_OFF || (name !== 'start' && !findOpen)) return;
    findOpen = name === 'start';
    postConsole('count', { name: 'find-' + name }).catch(() => {});
    if (name === 'start') noteUse('find');
    else if (name === 'ok') noteUse('ok');
}

noteUse('open');
document.addEventListener('visibilitychange', () => { if (!document.hidden) noteUse('open'); });

// 콘솔 설정. 못 받으면 공지 없이, 배너는 켠 채로 쓴다
let adsOn = true;
const NOTICE_KEY = 'webapp_notice_closed';

function openNoticeLink(link) {
    if (link === 'app:search') showPage('search');
    else if (link === 'app:found' || link === 'app:favorites') {
        libraryView = link === 'app:found' ? 'history' : 'saved';
        showPage('library');
    } else window.open(link, '_blank', 'noopener');
}

function showNotice(n) {
    const now = Date.now();
    let closed = null;
    try { closed = localStorage.getItem(NOTICE_KEY); } catch (e) {}
    if (!n || !n.enabled || !n.text || n.id === closed) return;
    if ((n.startAt && Date.parse(n.startAt) > now) || (n.endAt && Date.parse(n.endAt) <= now)) return;
    const link = /^(https:\/\/|app:(found|favorites|search)$)/.test(n.linkUrl || '') ? n.linkUrl : null;
    const text = $('notice-text');
    text.textContent = n.text;
    text.disabled = !link;
    text.onclick = () => openNoticeLink(link);
    $('notice-close').onclick = () => {
        $('notice').hidden = true;
        try { localStorage.setItem(NOTICE_KEY, n.id); } catch (e) {}
    };
    $('notice').hidden = false;
}

async function loadConsoleSettings() {
    try {
        const res = await fetch(CONSOLE_BASE + '/settings');
        const mine = res.ok && (await res.json()).settings[CLIENT];
        if (!mine) return;
        adsOn = mine.ads.inline;
        placeAd();
        showNotice(mine.notice);
    } catch (e) {
        console.warn('[콘솔 설정]', e.message);
    }
}
