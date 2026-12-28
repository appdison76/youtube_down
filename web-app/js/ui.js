// 공용 UI: 아이콘, 영상 목록, 담기, 저장, 공유, 알림
const ICONS = {
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
    settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    share: '<path d="M12 15V4M8 7.5l4-4 4 4M5 12v7h14v-7"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    plus: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
    folder: '<path d="M4 7a2 2 0 0 1 2-2h4l2 2.5h6a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>',
    download: '<path d="M12 4v11M8 11.5l4 4 4-4M5 19.5h14"/>',
};
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
document.querySelectorAll('[data-icon]').forEach(el => { el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)); });

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** YouTube 제목에 섞여 오는 &amp; &#39; 등을 원래 글자로 */
function decodeEntities(s) {
    const t = document.createElement('textarea');
    t.innerHTML = s || '';
    return t.value;
}
const watchUrl = (id) => 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** 아이콘에서 따온 빛살. 오른쪽 위로 갈수록 길고 금색 */
function drawRays(el, { r0, lo, hi, n = 72 }) {
    let seed = 4;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let d = '';
    for (let i = 0; i < n; i++) {
        const a = 2 * Math.PI * i / n - Math.PI / 2;
        const near = Math.max(0, Math.cos(a + Math.PI / 4));
        const r1 = r0 + lo + (hi - lo) * (0.25 * rnd() + 0.75 * near * (0.45 + 0.55 * rnd()));
        const p = (r) => (100 + r * Math.cos(a)).toFixed(1) + ' ' + (100 + r * Math.sin(a)).toFixed(1);
        d += `<path class="${near > 0.55 ? 'ray-gold' : 'ray-red'}" d="M${p(r0)}L${p(r1)}"/>`;
    }
    el.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true">${d}</svg>`;
}

let toastTimer = null;
function toast(message, actionLabel, action) {
    const el = $('toast');
    el.innerHTML = `<span>${esc(message)}</span>`;
    if (action) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = actionLabel;
        b.onclick = () => { el.hidden = true; action(); };
        el.append(b);
    }
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, action ? 5000 : 2600);
}

/** 검색 API 응답 → 영상 객체 */
function toVideo(item) {
    const id = item.id && item.id.videoId ? item.id.videoId : item.id;
    if (!id || typeof id !== 'string') return null;
    const s = item.snippet || {};
    const th = s.thumbnails && (s.thumbnails.medium || s.thumbnails.default);
    return { id, title: decodeEntities(s.title), author: decodeEntities(s.channelTitle), thumbnail: (th && th.url) || '', url: watchUrl(id) };
}

// 화면에 그려진 영상 (버튼에는 id만 두고 내용은 여기서 찾는다)
const videoCache = new Map();

const thumbHtml = (src) => src
    ? `<img class="row-thumb" src="${esc(src)}" alt="" loading="lazy">`
    : `<span class="row-thumb row-thumb-empty">${icon('play')}</span>`;

const saveButtonsHtml = (id) => window.__FROM_APP__ ? '' :
    `<div class="row-saves"><button type="button" class="save-btn" data-act="video" data-id="${esc(id)}">${icon('download')}영상</button>` +
    `<button type="button" class="save-btn" data-act="audio" data-id="${esc(id)}">${icon('download')}음악</button></div>`;

function heartHtml(id, on) {
    return `<button type="button" class="icon-btn heart${on ? ' is-on' : ''}" data-act="heart" data-id="${esc(id)}" aria-pressed="${on}" aria-label="보관함에 담기">${icon('heart')}</button>`;
}

/** 영상 목록 그리기. grouping: 보관함에서 그룹 버튼 표시 */
async function renderVideos(el, videos, { grouping = false } = {}) {
    const saved = new Set((await getAllItems('favorite').catch(() => [])).map(i => i.id));
    el.innerHTML = videos.map(v => {
        videoCache.set(v.id, v);
        return `<div class="row">
            <a class="row-main" href="${esc(v.url || watchUrl(v.id))}" target="_blank" rel="noopener" data-act="play" data-id="${esc(v.id)}">
                ${thumbHtml(v.thumbnail)}
                <span class="row-text"><span class="row-title">${esc(v.title)}</span><span class="row-sub">${esc([v.author, v.sizeText].filter(Boolean).join(' · '))}</span></span>
            </a>
            ${saveButtonsHtml(v.id)}
            <div class="row-actions">${grouping ? `<button type="button" class="icon-btn" data-act="group" data-id="${esc(v.id)}" aria-label="그룹에 넣기">${icon('folder')}</button>` : ''}${heartHtml(v.id, saved.has(v.id))}</div>
        </div>`;
    }).join('');
}

function syncHearts(id, on) {
    document.querySelectorAll('[data-act="heart"]').forEach(b => {
        if (b.dataset.id !== id) return;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on);
    });
}

async function toggleSaved(id) {
    try {
        const before = await getItem(id);
        if (before) {
            await removeItem(id);
            toast('보관함에서 뺐어요', '되돌리기', async () => { await addItem(before); syncHearts(id, true); document.dispatchEvent(new Event('librarychange')); });
        } else {
            const v = videoCache.get(id);
            if (!v) return;
            await addItem({ id, title: v.title, author: v.author, thumbnail: v.thumbnail, url: v.url, type: 'favorite' });
            toast('보관함에 담았어요');
        }
        syncHearts(id, !before);
        document.dispatchEvent(new Event('librarychange'));
    } catch (e) {
        console.error(e);
        toast('보관함을 저장하지 못했어요');
    }
}

/** 저장: 새 창을 열지 않고, 아래쪽 패널에 준비 → 받는 중 → 완료를 보여 준다 */
let saving = null;
const savePanel = $('save-panel');

function showSavePanel(state, text, buttons) {
    savePanel.dataset.state = state;
    $('save-status').textContent = text;
    $('save-buttons').replaceChildren(...buttons.map(([label, fn]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.onclick = fn;
        return b;
    }));
    savePanel.hidden = false;
}
const closeSavePanel = () => { savePanel.hidden = true; };

function downloadFile(file) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function saveMedia(kind, id) {
    const v = videoCache.get(id);
    if (!v) return;
    if (saving) { toast('지금 받는 파일이 끝나면 다시 눌러 주세요'); return; }
    const label = kind === 'video' ? '영상' : '음악';
    const job = saving = new AbortController();
    const startedAt = Date.now();
    let received = 0;
    const cancel = [['취소', () => job.abort()]];
    $('save-title').textContent = v.title || label;
    const update = () => {
        const sec = Math.floor((Date.now() - startedAt) / 1000);
        $('save-status').textContent = received
            ? `${label} 받는 중 · ${(received / 1048576).toFixed(1)}MB`
            : `${label} 준비 중 · ${sec}초${sec >= 20 ? ' · 긴 영상은 오래 걸려요' : ''}`;
    };
    showSavePanel('busy', `${label} 준비 중`, cancel);
    const timer = setInterval(update, 500);
    try {
        const file = await downloadMedia(kind, v.url, v.title || kind, { signal: job.signal, onProgress: (n) => { received = n; } });
        if (isIOS) {
            // 아이폰은 누른 직후에만 저장 창을 열 수 있어, 다 받은 뒤 한 번 더 누르게 한다
            const canShare = navigator.canShare && navigator.canShare({ files: [file] });
            showSavePanel('done', '다 받았어요. 저장할 곳을 골라 주세요', [['저장하기', async () => {
                if (!canShare) { downloadFile(file); closeSavePanel(); return; }
                try { await navigator.share({ files: [file] }); closeSavePanel(); } catch (e) { if (e.name !== 'AbortError') downloadFile(file); }
            }], ['닫기', closeSavePanel]]);
        } else {
            downloadFile(file);
            showSavePanel('done', `${label}을 저장했어요 · ${(file.size / 1048576).toFixed(1)}MB`, [['닫기', closeSavePanel]]);
        }
    } catch (e) {
        if (job.signal.aborted) { closeSavePanel(); toast('저장을 취소했어요'); } else {
            console.error('[저장] 실패:', e);
            showSavePanel('error', `${label}을 받지 못했어요`, [['다시 시도', () => saveMedia(kind, id)], ['닫기', closeSavePanel]]);
        }
    } finally {
        clearInterval(timer);
        saving = null;
    }
}
window.addEventListener('beforeunload', (e) => { if (saving) e.preventDefault(); });

async function shareLink(title, url) {
    if (navigator.share) {
        try { await navigator.share({ title, url }); } catch (e) { if (e.name !== 'AbortError') toast('공유하지 못했어요'); }
        return;
    }
    try { await navigator.clipboard.writeText(url); toast('링크를 복사했어요'); } catch (e) { toast('링크를 복사하지 못했어요'); }
}

// 최근 본 영상
const RECENT_VIDEOS_KEY = 'webapp_recent_videos';
function getRecentVideos() {
    try { const a = JSON.parse(localStorage.getItem(RECENT_VIDEOS_KEY)); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function rememberVideo(v) {
    if (!v) return;
    const { id, title, author, thumbnail, url } = v;
    const list = [{ id, title, author, thumbnail, url }, ...getRecentVideos().filter(x => x.id !== id)].slice(0, 10);
    try { localStorage.setItem(RECENT_VIDEOS_KEY, JSON.stringify(list)); } catch (e) {}
}

document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const { act, id } = el.dataset;
    if (act === 'play') rememberVideo(videoCache.get(id));
    else if (act === 'heart') toggleSaved(id);
    else if (act === 'video' || act === 'audio') saveMedia(act, id);
    else if (act === 'group') openGroupDialog(id);
});

// 대화상자: 닫기 버튼과 바깥 누르기
document.querySelectorAll('dialog').forEach(d => {
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
});
