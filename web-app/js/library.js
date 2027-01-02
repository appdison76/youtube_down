// 보관함: 담은 노래, 찾은 기록, 그룹
const libraryItems = $('library-items');
const librarySearch = $('library-search');
const libraryFootBtn = $('library-foot-btn');
let libraryView = 'saved';
let activeGroup = null;

function formatWhen(ts) {
    const d = new Date(ts);
    const time = d.toLocaleTimeString(LANG, { hour: 'numeric', minute: '2-digit' });
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const ago = Math.round((day(new Date()) - day(d)) / 86400000);
    if (ago === 0) return T('오늘') + ' ' + time;
    if (ago === 1) return T('어제');
    return d.toLocaleDateString(LANG, { month: 'long', day: 'numeric' });
}

/** 찾은 노래 목록. 누르면 그 노래로 다시 찾는다 */
function renderSongs(el, songs, { removable = false } = {}) {
    el.innerHTML = songs.map(s => `<div class="row">
        <button type="button" class="row-main" data-song="${esc([s.title, s.artist].filter(Boolean).join(' '))}">
            ${thumbHtml(s.thumbnail)}
            <span class="row-text"><span class="row-title">${esc(s.title)}</span><span class="row-sub">${esc([s.artist, formatWhen(s.timestamp)].filter(Boolean).join(' · '))}</span></span>
        </button>
        <div class="row-actions">
            ${s.url ? `<a class="icon-btn" style="color:inherit" data-act="play" href="${esc(s.url)}" target="_blank" rel="noopener" aria-label="${T('YouTube에서 듣기')}">${icon('play')}</a>` : ''}
            ${removable ? `<button type="button" class="icon-btn" data-remove-song="${s.id}" aria-label="${T('기록에서 지우기')}">${icon('close')}</button>` : ''}
        </div>
    </div>`).join('');
}
document.addEventListener('click', async (e) => {
    const song = e.target.closest('[data-song]');
    if (song) { showPage('search'); runSearch(song.dataset.song); return; }
    const del = e.target.closest('[data-remove-song]');
    if (del) { await removeHistory(Number(del.dataset.removeSong)); loadLibrary(); }
});

async function loadLibrary() {
    const q = librarySearch.value.trim().toLowerCase();
    const match = (...f) => !q || f.some(t => decodeEntities(t).toLowerCase().includes(q));
    const saved = libraryView === 'saved';
    if (!saved) noteUse('list');
    document.querySelectorAll('.segments button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === libraryView));
    $('group-chips').hidden = !saved;
    libraryFootBtn.hidden = true;
    try {
        if (saved) {
            const [all, groups] = await Promise.all([getAllItems('favorite'), getGroups()]);
            if (!groups.some(g => g.id === activeGroup)) activeGroup = null;
            $('group-chips').innerHTML = [{ id: '', name: T('전체') }, ...groups].map(g =>
                `<button type="button" class="chip" data-group="${g.id}" aria-pressed="${(g.id || null) === activeGroup}">${esc(g.name)}</button>`).join('')
                + '<button type="button" class="chip" data-group="new">' + T('+ 그룹') + '</button>';
            const items = all.filter(i => (!activeGroup || (i.groupIds || []).includes(activeGroup)) && match(i.title, i.author, i.artist))
                .map(i => ({ ...i, title: decodeEntities(i.title), author: decodeEntities(i.author || i.artist) }));
            if (items.length) await renderVideos(libraryItems, items, { grouping: true });
            else libraryItems.innerHTML = `<p class="empty">${q ? T('찾는 노래가 없어요.') : activeGroup ? T('이 그룹은 비어 있어요. 노래 옆의 폴더를 눌러 넣어 보세요.') : T('마음에 드는 노래의 하트를 누르면 여기에 모여요.')}</p>`;
            libraryFootBtn.hidden = !activeGroup;
            libraryFootBtn.textContent = T('이 그룹 지우기');
        } else {
            const songs = (await getHistory()).filter(s => match(s.title, s.artist));
            if (songs.length) renderSongs(libraryItems, songs, { removable: true });
            else libraryItems.innerHTML = `<p class="empty">${q ? T('찾는 노래가 없어요.') : T('듣기로 찾은 노래가 여기에 남아요.')}</p>`;
            libraryFootBtn.hidden = !songs.length || !!q;
            libraryFootBtn.textContent = T('찾은 기록 모두 지우기');
        }
    } catch (e) {
        console.error('[보관함]', e);
        libraryItems.innerHTML = `<p class="empty">${T('보관함을 열지 못했어요. 페이지를 새로고침해 주세요.')}</p>`;
    }
}

document.querySelector('.segments').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (b) { libraryView = b.dataset.view; loadLibrary(); }
});
$('library-search-btn').addEventListener('click', (e) => {
    librarySearch.hidden = !librarySearch.hidden;
    e.currentTarget.setAttribute('aria-expanded', !librarySearch.hidden);
    if (!librarySearch.hidden) librarySearch.focus();
    else if (librarySearch.value) { librarySearch.value = ''; loadLibrary(); }
});
librarySearch.addEventListener('input', loadLibrary);
libraryFootBtn.addEventListener('click', async () => {
    if (libraryView === 'saved') {
        if (!confirm(T('이 그룹을 지울까요? 담은 노래는 그대로 남아요.'))) return;
        await deleteGroup(activeGroup);
        activeGroup = null;
    } else {
        if (!confirm(T('찾은 기록을 모두 지울까요? 되돌릴 수 없어요.'))) return;
        await clearHistory();
    }
    loadLibrary();
});
document.addEventListener('librarychange', () => { if (!$('library-page').hidden) loadLibrary(); });

// 그룹 대화상자. groupTarget이 없으면 그룹 만들기만
let groupTarget = null;
$('group-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-group]');
    if (!b) return;
    if (b.dataset.group === 'new') { openGroupDialog(null); return; }
    activeGroup = Number(b.dataset.group) || null;
    loadLibrary();
});
async function openGroupDialog(videoId) {
    groupTarget = videoId;
    $('group-title').textContent = videoId ? T('그룹에 넣기') : T('새 그룹');
    $('group-name').value = '';
    await renderGroupOptions();
    $('group-dialog').showModal();
}
async function renderGroupOptions() {
    const item = groupTarget && await getItem(groupTarget);
    const groups = item ? await getGroups() : [];
    $('group-options').innerHTML = groups.map(g =>
        `<label class="switch-row"><span>${esc(g.name)}</span><input type="checkbox" value="${g.id}" ${(item.groupIds || []).includes(g.id) ? 'checked' : ''}></label>`).join('');
}
async function setInGroup(groupId, on) {
    const item = await getItem(groupTarget);
    if (!item) return;
    const rest = (item.groupIds || []).filter(g => g !== groupId);
    await addItem({ ...item, groupIds: on ? [...rest, groupId] : rest });
}
$('group-options').addEventListener('change', (e) => setInGroup(Number(e.target.value), e.target.checked));
$('group-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('group-name').value.trim();
    if (!name) return;
    if ((await getGroups()).some(g => g.name === name)) { $('group-name').select(); return; }
    const id = await addGroup(name);
    $('group-name').value = '';
    if (groupTarget) { await setInGroup(id, true); renderGroupOptions(); }
    else $('group-dialog').close();
});
$('group-dialog').addEventListener('close', loadLibrary);
