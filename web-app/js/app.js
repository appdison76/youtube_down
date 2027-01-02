/**
 * true(평상시): URL에 from_app=1이면 재생만 UI (앱에서 연 경우, 심사 대응).
 * false: 앱에서 열어도 영상/음악 다운로드 UI (이 파일만 false로 바꾸면 됨).
 */
const FROM_APP_PLAY_ONLY_MODE = false;

window.__FROM_APP__ =
  FROM_APP_PLAY_ONLY_MODE &&
  (new URLSearchParams(location.search).get('from_app') === '1');

// 화면 전환
const PAGES = ['recognition', 'search', 'library'];

/** 쿠팡 배너를 보고 있는 화면의 광고 자리로 옮긴다. 듣기 홈에는 광고가 없다 */
function placeAd() {
    const ad = document.querySelector('.ads-section');
    const page = document.querySelector('.page:not([hidden])');
    const slot = page.querySelector('.ad-slot');
    ad.hidden = !adsOn || LANG !== 'ko' || page.id === 'recognition-page' && page.dataset.state !== 'result';
    if (!ad.hidden && ad.parentNode !== slot) slot.append(ad);
}

function showPage(name) {
    if (session) cancelListening();
    PAGES.forEach(p => { $(p + '-page').hidden = p !== name; });
    document.querySelectorAll('.tab').forEach(t => {
        if (t.dataset.page === name) t.setAttribute('aria-current', 'page');
        else t.removeAttribute('aria-current');
    });
    if (name === 'recognition') renderHomeHistory();
    if (name === 'search' && !searchInput.value.trim()) showSearchHome();
    if (name === 'library') loadLibrary();
    placeAd();
    window.scrollTo(0, 0);
}
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => {
    // 듣기 탭을 한 번 더 누르면 결과를 닫고 처음으로
    if (t.dataset.page === 'recognition' && !$('recognition-page').hidden) showListenHome();
    showPage(t.dataset.page);
}));
$('header-home-btn').addEventListener('click', () => { showListenHome(); showPage('recognition'); });
$('home-history-all').addEventListener('click', () => { libraryView = 'history'; showPage('library'); });
$('settings-btn').addEventListener('click', () => $('settings-dialog').showModal());
$('settings-mic').addEventListener('click', () => { $('settings-dialog').close(); openMicHelp(); });

$('kakao-bar').hidden = !window.IN_APP;
$('kakao-bar-app').textContent = T(window.IN_APP);
$('kakao-bar').addEventListener('click', window.openOutside);
// 화면이 다 만들어진 뒤에 넘긴다: 페이지 맨 위에서 바로 넘기면 남은 화면이 열리다 멈춤
if (window.IN_APP_AUTO) setTimeout(window.openOutside, 300);

// PRO 설치는 안드로이드 APK라 아이폰에서는 숨기고, 홈 화면 추가 안내를 대신 보여 준다
const A2HS_KEY = 'webapp_a2hs_closed';
$('pro-install-banner').hidden = isIOS;
$('pro-install-banner').addEventListener('click', () => noteUse('install'));
let a2hsClosed = false;
try { a2hsClosed = localStorage.getItem(A2HS_KEY) === '1'; } catch (e) {}
$('a2hs-card').hidden = !isIOS || isStandalone || a2hsClosed;
$('a2hs-close').addEventListener('click', () => {
    $('a2hs-card').hidden = true;
    try { localStorage.setItem(A2HS_KEY, '1'); } catch (e) {}
});

// 앱에서 링크로 올 때: ?page=save 또는 #save(예전 링크복사 탭)는 찾기로, url= 이 있으면 바로 불러온다
(function openFromLink() {
    const params = new URLSearchParams(location.search);
    let page = params.get('page') || location.hash.slice(1);
    if (page === 'save') page = 'search';
    const url = params.get('url');
    if (url) {
        showPage('search');
        const raw = url.trim();
        runSearch(/^[a-zA-Z0-9_-]{11}$/.test(raw) ? watchUrl(raw) : raw);
    } else {
        showPage(PAGES.includes(page) ? page : 'recognition');
    }
})();
loadConsoleSettings();
