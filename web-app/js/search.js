// 찾기: 검색어와 YouTube 링크를 한 칸에서 처리
const searchInput = $('search-input');
const searchClearBtn = $('search-clear-btn');
const searchResults = $('search-results');
const searchSuggestions = $('search-suggestions');
const RECENT_SEARCHES_KEY = 'webapp_recent_searches';
const MAX_RECENT_SEARCHES = 15;
const AUTOCOMPLETE_KEY = 'webapp_autocomplete_enabled';

/** YouTube 링크면 영상 ID, 아니면 null. 앱에서 넘어온 잘린 주소도 받는다 */
function parseYoutubeId(raw) {
    let u = (raw || '').trim();
    if (u.startsWith(':om/') || u.startsWith('om/')) u = 'https://www.youtub' + u;
    if (u.startsWith('be.com/')) u = 'https://www.youtu' + u;
    const m = u.match(/(?:youtube\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:shorts|live|embed)\/|youtube\.com\/watch\?(?:[^\s#]*&)?v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/i);
    return m ? m[1] : null;
}

function getRecentSearches() {
    try { const a = JSON.parse(localStorage.getItem(RECENT_SEARCHES_KEY)); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function setRecentSearches(list) {
    try { localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(list.slice(0, MAX_RECENT_SEARCHES))); } catch (e) {}
}
function isAutocompleteEnabled() {
    try { return localStorage.getItem(AUTOCOMPLETE_KEY) !== 'false'; } catch (e) { return true; }
}

// 검색어 추천
let suggestTimer = null;
function hideSuggestions() {
    clearTimeout(suggestTimer);
    searchSuggestions.hidden = true;
}
function updateSuggestions() {
    hideSuggestions();
    const q = searchInput.value.trim();
    if (!q || !isAutocompleteEnabled() || parseYoutubeId(q)) return;
    suggestTimer = setTimeout(async () => {
        const recent = getRecentSearches().filter(t => t.toLowerCase().includes(q.toLowerCase())).slice(0, 4);
        const server = (await getSearchSuggestions(q)).filter(t => typeof t === 'string' && !recent.includes(t));
        if (searchInput.value.trim() !== q || document.activeElement !== searchInput) return;
        const item = (t, ic) => `<div><button type="button" class="suggest" data-q="${esc(t)}">${icon(ic)}<span>${esc(t)}</span></button></div>`;
        searchSuggestions.innerHTML = recent.map(t => item(t, 'clock')).join('') + server.map(t => item(t, 'search')).join('');
        searchSuggestions.hidden = !searchSuggestions.innerHTML;
    }, 280);
}
// 누르는 순간 입력칸 포커스가 빠져 목록이 먼저 닫히는 것을 막는다
searchSuggestions.addEventListener('pointerdown', (e) => e.preventDefault());
searchSuggestions.addEventListener('click', (e) => {
    const b = e.target.closest('[data-q]');
    if (b) runSearch(b.dataset.q);
});

searchInput.addEventListener('input', () => {
    searchClearBtn.hidden = !searchInput.value;
    updateSuggestions();
});
searchInput.addEventListener('blur', () => setTimeout(hideSuggestions, 150));
searchInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideSuggestions(); });
searchInput.addEventListener('paste', () => setTimeout(() => {
    if (parseYoutubeId(searchInput.value)) runSearch(searchInput.value);
}, 0));
$('search-form').addEventListener('submit', (e) => { e.preventDefault(); runSearch(searchInput.value); });
searchClearBtn.addEventListener('click', () => {
    searchInput.value = '';
    showSearchHome();
    searchInput.focus();
});
$('paste-btn').addEventListener('click', async () => {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch (e) {
        searchInput.focus();
        toast(T('입력칸을 길게 눌러 붙여넣어 주세요'));
        return;
    }
    if (parseYoutubeId(text)) runSearch(text);
    else toast(T('복사한 YouTube 링크가 없어요'));
});

let searchSeq = 0;
function showSearchHome() {
    searchSeq++;
    searchResults.innerHTML = '';
    searchClearBtn.hidden = true;
    hideSuggestions();
    $('search-home').hidden = false;
    const recent = getRecentSearches();
    $('recent-searches').hidden = !recent.length;
    $('recent-chips').innerHTML = recent.slice(0, 8).map(t => `<button type="button" class="chip" data-q="${esc(t)}">${esc(t)}</button>`).join('');
    const videos = getRecentVideos();
    $('recent-videos').hidden = !videos.length;
    renderVideos($('recent-videos-list'), videos.slice(0, 5));
}
$('recent-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-q]');
    if (b) runSearch(b.dataset.q);
});
$('recent-clear').addEventListener('click', () => { setRecentSearches([]); showSearchHome(); });

const formatSize = (n) => typeof n === 'number' && n > 0
    ? T('약') + ' ' + (n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.round(n / 1024) + 'KB') : '';

async function runSearch(text) {
    const q = (text || '').trim();
    if (!q) return;
    const seq = ++searchSeq;
    const videoId = parseYoutubeId(q);
    noteUse(videoId ? 'link' : 'search');
    searchInput.value = videoId ? watchUrl(videoId) : q; // 공유 문구가 섞인 링크는 주소만 남긴다
    searchInput.blur();
    searchClearBtn.hidden = false;
    hideSuggestions();
    $('search-home').hidden = true;
    const say = (t) => { searchResults.innerHTML = `<p class="empty">${t}</p>`; };
    say(videoId ? T('영상을 불러오고 있어요') : T('찾고 있어요'));
    try {
        let videos;
        if (videoId) {
            const info = await getVideoInfo(watchUrl(videoId));
            videos = [{ id: videoId, title: decodeEntities(info.title), author: decodeEntities(info.author), thumbnail: info.thumbnail || '', url: watchUrl(videoId), sizeText: formatSize(info.filesize || info.filesize_approx) }];
        } else {
            setRecentSearches([q, ...getRecentSearches().filter(t => t !== q)]);
            videos = ((await searchYouTube(q)).items || []).map(toVideo).filter(Boolean);
        }
        if (seq !== searchSeq) return;
        if (!videos.length) { say(T('찾은 영상이 없어요. 다른 말로 찾아보세요.')); return; }
        const list = document.createElement('div');
        list.className = 'rows';
        await renderVideos(list, videos);
        if (seq === searchSeq) searchResults.replaceChildren(list);
    } catch (e) {
        console.error('[찾기] 실패:', e);
        if (seq !== searchSeq) return;
        if (/429/.test(e.message)) say(T('오늘 검색할 수 있는 횟수를 다 썼어요. YouTube 링크를 붙여넣으면 계속 찾을 수 있어요.'));
        else say(videoId ? T('영상을 불러오지 못했어요. 링크를 확인하고 다시 해 주세요.') : T('찾지 못했어요. 잠시 뒤 다시 해 주세요.'));
    }
}

const autocompleteToggle = $('search-autocomplete-toggle');
autocompleteToggle.checked = isAutocompleteEnabled();
autocompleteToggle.addEventListener('change', () => {
    try { localStorage.setItem(AUTOCOMPLETE_KEY, String(autocompleteToggle.checked)); } catch (e) {}
});
