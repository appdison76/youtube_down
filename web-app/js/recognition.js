// 듣기: 녹음 → 인식 → YouTube 영상 찾기
const LISTEN_SECONDS = 10;
const recognitionPage = $('recognition-page');
const recognitionBtn = $('recognition-btn');
const listenTitle = $('listen-title');
const listenHint = $('listen-hint');
const micHelpBtn = $('mic-help-btn');

let session = null; // 진행 중인 듣기. 취소하면 null이 되어 늦게 온 결과를 버린다
let currentSong = null;

function setListenState(state, title, hint) {
    recognitionPage.dataset.state = state;
    document.body.classList.toggle('is-busy', state === 'listening' || state === 'finding');
    micHelpBtn.hidden = true;
    if (title) listenTitle.textContent = title;
    if (hint) listenHint.textContent = hint;
    recognitionBtn.disabled = state === 'finding';
    recognitionBtn.setAttribute('aria-label', state === 'listening' ? T('지금까지 들은 소리로 찾기') : T('노래 듣기 시작'));
}
const showListenHome = () => setListenState('idle', T('눌러서 노래 찾기'), T('주변에서 나오는 음악을 10초쯤 들어요'));
const showListenError = (title, hint) => setListenState('error', title, hint);

recognitionBtn.addEventListener('click', () => {
    if (recognitionPage.dataset.state === 'listening') finishListening(session);
    else if (!session) startListening();
});
$('listen-cancel').addEventListener('click', cancelListening);
$('result-close').addEventListener('click', () => { showListenHome(); renderHomeHistory(); });
$('result-share').addEventListener('click', () => {
    if (!currentSong) return;
    const name = [currentSong.title, currentSong.artist].filter(Boolean).join(' - ');
    shareLink(name, currentSong.url || 'https://www.youtube.com/results?search_query=' + encodeURIComponent(name));
});
micHelpBtn.addEventListener('click', openMicHelp);

function releaseMic(s) {
    clearInterval(s.timer);
    if (s.stream) s.stream.getTracks().forEach(t => t.stop());
}
function cancelListening() {
    const s = session;
    session = null;
    if (s) {
        countFind('stop');
        if (s.recorder && s.recorder.state !== 'inactive') s.recorder.stop();
        releaseMic(s);
    }
    showListenHome();
}
function finishListening(s) {
    if (s && s === session && s.recorder && s.recorder.state === 'recording') s.recorder.stop();
}

/** 브라우저마다 되는 녹음 형식이 다르다 (크롬 webm, 아이폰 mp4) */
function pickMimeType() {
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    return types.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
}

async function startListening() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
        showListenError(T('여기서는 들을 수 없어요'), window.isSecureContext ? T('크롬이나 Safari에서 열어 주세요') : T('https 주소로 접속해 주세요'));
        return;
    }
    const s = session = { chunks: [] };
    listenHint.textContent = T('마이크를 켜고 있어요');
    try {
        // 통화용 보정(에코·소음 제거)은 음악 소리를 망가뜨리므로 끈다
        s.stream = await navigator.mediaDevices.getUserMedia({
            audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        if (session !== s) { releaseMic(s); return; }
        const mimeType = pickMimeType();
        s.recorder = new MediaRecorder(s.stream, mimeType ? { mimeType, audioBitsPerSecond: 128000 } : undefined);
        s.recorder.ondataavailable = (e) => { if (e.data.size) s.chunks.push(e.data); };
        s.recorder.onstop = () => { releaseMic(s); if (session === s) identify(s); };
        s.recorder.start();
    } catch (e) {
        console.error('[듣기] 마이크 오류:', e.name, e.message);
        releaseMic(s);
        if (session !== s) return;
        session = null;
        if (e.name === 'NotAllowedError' || e.name === 'SecurityError') {
            showListenError(T('마이크를 켜 주세요'), T('마이크를 허용한 뒤 버튼을 다시 눌러 주세요'));
            micHelpBtn.hidden = false;
        } else if (e.name === 'NotFoundError') {
            showListenError(T('마이크를 찾지 못했어요'), T('마이크가 연결되어 있는지 확인해 주세요'));
        } else {
            showListenError(T('마이크를 켤 수 없어요'), T('다른 앱이 마이크를 쓰고 있다면 끄고 다시 눌러 주세요'));
        }
        return;
    }
    countFind('start');
    setListenState('listening', T('듣고 있어요'), T('소리가 나는 쪽으로 휴대폰을 가까이 대 주세요'));
    const endAt = Date.now() + LISTEN_SECONDS * 1000;
    const tick = () => {
        const left = Math.ceil((endAt - Date.now()) / 1000);
        $('orb-count').textContent = Math.max(left, 0);
        if (left <= 0) finishListening(s);
    };
    tick();
    s.timer = setInterval(tick, 200);
}

/**
 * 녹음을 WAV로 바꾼다. 아이폰은 mp4로 녹음하는데 서버는 webm/ogg만 변환하므로,
 * 어느 기기든 같은 형식으로 보내기 위해 브라우저에서 미리 바꾼다.
 */
async function toWav(blob) {
    const RATE = 22050;
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const decoded = await new Ctx(1, 1, 44100).decodeAudioData(await blob.arrayBuffer());
    const ctx = new Ctx(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE);
    const src = ctx.createBufferSource();
    src.buffer = decoded;
    src.connect(ctx.destination);
    src.start();
    const pcm = (await ctx.startRendering()).getChannelData(0);
    const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const text = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    text(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); text(8, 'WAVEfmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    text(36, 'data'); v.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
    return new Blob([v], { type: 'audio/wav' });
}

async function identify(s) {
    setListenState('finding', T('찾고 있어요'), T('어떤 노래인지 알아보는 중이에요'));
    try {
        const recorded = new Blob(s.chunks, { type: s.recorder.mimeType || 'audio/webm' });
        const audio = await toWav(recorded).catch(e => { console.warn('[듣기] WAV 변환 실패, 원본 전송:', e); return recorded; });
        const song = await recognizeMusic(audio);
        if (session !== s) return;
        let videos = [];
        try {
            const data = await searchYouTube(`${song.title} ${song.artist}`.trim(), 10);
            videos = (data.items || []).map(toVideo).filter(Boolean);
        } catch (e) { console.error('[듣기] YouTube 검색 실패:', e); }
        if (session !== s) return;
        session = null;
        countFind('ok');
        const first = videos[0];
        currentSong = { title: song.title || T('제목 없음'), artist: song.artist || '', album: song.album || '', thumbnail: first ? first.thumbnail : '', videoId: first ? first.id : '', url: first ? first.url : '' };
        addHistory(currentSong).catch(e => console.error('[듣기] 기록 저장 실패:', e));
        await showResult(currentSong, videos);
    } catch (e) {
        console.error('[듣기] 인식 실패:', e);
        if (session !== s) return;
        session = null;
        countFind('fail');
        if (/404/.test(e.message)) showListenError(T('노래를 찾지 못했어요'), T('소리를 조금 더 키우고 다시 눌러 주세요'));
        else showListenError(T('연결이 잘 안 돼요'), T('잠시 뒤 버튼을 다시 눌러 주세요'));
    }
}

async function showResult(song, videos) {
    $('result-title').textContent = song.title;
    $('result-artist').textContent = [song.artist, song.album].filter(Boolean).join(' · ');
    $('result-thumbnail').src = song.thumbnail || 'data:,';
    document.querySelector('.result-art').classList.toggle('no-image', !song.thumbnail);
    const [first, ...others] = videos;
    if (first) {
        videoCache.set(first.id, first);
        const saved = await hasItem(first.id).catch(() => false);
        $('result-actions').innerHTML =
            `<a class="btn btn-main" href="${esc(first.url)}" target="_blank" rel="noopener" data-act="play" data-id="${esc(first.id)}">${icon('play')}${T('YouTube에서 듣기')}</a>${heartHtml(first.id, saved)}${saveButtonsHtml(first.id)}`;
    } else {
        $('result-actions').innerHTML = '';
    }
    await renderVideos($('recognition-youtube-results'), others);
    $('result-others').hidden = !others.length;
    $('result-empty').hidden = !!first;
    setListenState('result');
    placeAd();
    window.scrollTo(0, 0);
}

function openMicHelp() {
    const steps = isIOS
        ? [T('주소창 옆의 메뉴 버튼(가가 또는 ⋯)을 눌러요'), T('웹사이트 설정을 열어요'), T('마이크를 ‘허용’으로 바꿔요'), T('이 화면으로 돌아와 버튼을 다시 눌러요')]
        : /Android/i.test(navigator.userAgent)
            ? [T('주소창 왼쪽 아이콘이나 메뉴(⋮)를 눌러요'), T('권한 또는 사이트 설정을 열어요'), T('마이크를 ‘허용’으로 바꿔요'), T('이 화면으로 돌아와 버튼을 다시 눌러요')]
            : [T('주소창 왼쪽의 사이트 정보 아이콘을 눌러요'), T('마이크를 ‘허용’으로 바꿔요'), T('페이지를 새로고침해요')];
    $('mic-steps').innerHTML = steps.map(t => `<li>${t}</li>`).join('');
    $('mic-dialog').showModal();
}

async function renderHomeHistory() {
    const songs = (await getHistory().catch(() => [])).slice(0, 2);
    $('home-history').hidden = !songs.length;
    renderSongs($('home-history-list'), songs);
}
