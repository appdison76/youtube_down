// API 설정 - install-page config 로드, 이중화(primary 실패 시 Railway)
// 상대 경로 사용 → 같은 오리진(github.io / 커스텀 도메인)에서 CORS 없이 로드
const CONFIG_URL = (function () {
  try {
    return new URL('install-page/config.json', window.location.href).href;
  } catch (_) {
    return 'https://melodysnap-app.mediacommercelab.com/web-app/install-page/config.json';
  }
})();
const DEFAULT_PRIMARY = 'https://melodysnap.mediacommercelab.com';
// 예비 서버(레일웨이)는 지금 안 씀. 다시 쓰려면: 레일웨이를 켠 뒤 아래 두 줄의 주석을 바꾸고,
// install-page/config.json 의 apiBaseUrls 에도 이 주소를 다시 넣기
// const DEFAULT_SERVERS = [DEFAULT_PRIMARY, 'https://youtubedown-production.up.railway.app'];
const DEFAULT_SERVERS = [DEFAULT_PRIMARY];

let cachedConfig = null;
let configLoadPromise = null;

async function loadConfig() {
  if (cachedConfig) return cachedConfig;
  if (configLoadPromise) return configLoadPromise;
  configLoadPromise = (async () => {
    try {
      const res = await fetch(CONFIG_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('config fetch failed');
      const config = await res.json();
      if (config && (config.apiBaseUrl || (config.apiBaseUrls && config.apiBaseUrls.length > 0))) {
        cachedConfig = config;
        return config;
      }
      throw new Error('invalid config');
    } catch (e) {
      console.warn('[web-app API] Config load failed, using default order (DEFAULT_SERVERS):', e?.message);
      cachedConfig = { apiBaseUrls: DEFAULT_SERVERS, source: 'default' };
      return cachedConfig;
    }
  })();
  return configLoadPromise;
}

async function getApiBaseUrls() {
  const config = await loadConfig();
  if (config.apiBaseUrls && Array.isArray(config.apiBaseUrls) && config.apiBaseUrls.length > 0) {
    return config.apiBaseUrls.filter(Boolean);
  }
  const primary = config.apiBaseUrl || (window.API_BASE_URL || DEFAULT_PRIMARY);
  return [...new Set([primary, ...DEFAULT_SERVERS])];
}

// 서버 로그에서 웹 요청을 구분하는 표시
const WEB_CLIENT_HEADERS = { 'X-Client': 'web-app' };

async function fetchWithFallback(path, init = {}) {
  const baseUrls = await getApiBaseUrls();
  let lastError = null;
  for (let i = 0; i < baseUrls.length; i++) {
    const base = baseUrls[i].replace(/\/$/, '');
    const url = base + (path.startsWith('/') ? path : '/' + path);
    try {
      const res = await fetch(url, { ...init, headers: { ...WEB_CLIENT_HEADERS, ...(init.headers || {}) } });
      if (res.ok) {
        if (i > 0) console.log('[web-app API] Fallback succeeded with URL #' + (i + 1), base);
        return res;
      }
      throw new Error('HTTP ' + res.status);
    } catch (e) {
      // 서버가 답한 오류(404 노래 없음, 429 횟수 초과)를 다음 서버의 연결 실패가 덮지 않게 한다
      if (!/^HTTP (404|429)$/.test(lastError?.message)) lastError = e;
      console.warn('[web-app API] Request failed for', base, e?.message);
      if (i < baseUrls.length - 1) console.log('[web-app API] Trying next URL...');
    }
  }
  throw lastError || new Error('All API URLs failed');
}

// 음악 인식 API (검색/다운로드와 동일 이중화: config.apiBaseUrls 순서대로 노트북·Railway 등 시도)
async function recognizeMusic(audioBlob) {
  const response = await fetchWithFallback('/api/recognize', {
    method: 'POST',
    body: (() => {
      const fd = new FormData();
      const ext = /wav/.test(audioBlob.type) ? 'wav' : /mp4/.test(audioBlob.type) ? 'm4a' : 'webm';
      fd.append('audio', audioBlob, 'recording.' + ext);
      return fd;
    })(),
  });
  if (!response.ok) throw new Error('음악 인식에 실패했습니다.');
  return await response.json();
}

// YouTube 검색 API (이중화)
async function searchYouTube(query, maxResults = 20) {
  const response = await fetchWithFallback('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, maxResults }),
  });
  if (!response.ok) throw new Error('검색에 실패했습니다.');
  return await response.json();
}

// 검색 자동완성 (서버 /api/autocomplete 사용)
async function getSearchSuggestions(query) {
  if (!query || !query.trim()) return [];
  try {
    const response = await fetchWithFallback('/api/autocomplete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query.trim() }),
    });
    if (!response.ok) return [];
    const list = await response.json();
    return Array.isArray(list) ? list : [];
  } catch (e) {
    console.warn('[autocomplete]', e?.message || e);
    return [];
  }
}

// YouTube 영상 정보 (이중화)
async function getVideoInfo(url) {
  const response = await fetchWithFallback('/api/video-info', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  if (!response.ok) throw new Error('영상 정보를 가져오는데 실패했습니다.');
  return await response.json();
}

// 파일명으로 쓸 수 있게 제목 정리 (불가 문자 제거, 길이 제한)
function sanitizeFileName(title) {
  if (!title || typeof title !== 'string') return '';
  const s = title.replace(/[/\\:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
  return s.length > 180 ? s.slice(0, 180) : s;
}

// ngrok 등이 HTML 에러 페이지를 200으로 줄 수 있음 → 실제 미디어인지 검사
async function isLikelyMediaResponse(res, blob) {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) return false;
  if (blob && blob.type && blob.type.toLowerCase().includes('text/html')) return false;
  if (blob && blob.size < 5000) return false; // 에러 HTML은 보통 수 KB 이하
  // Content-Type이 없거나 애매할 때: 앞부분이 HTML이면 실패 (Visit Site / ERR_NGROK 등)
  if (blob && blob.size > 0 && blob.size < 500000) {
    const head = await blob.slice(0, 300).text();
    if (/<\s*\!?\s*html|<\s*\!?\s*DOCTYPE|<\s*title|ngrok|Visit Site|ERR_NGROK/i.test(head)) return false;
  }
  return true;
}

/**
 * 파일을 이 화면에서 직접 받는다 (진행 상태를 보여 주기 위해). config 순서대로 서버를 시도.
 * onProgress(받은 바이트): 0이면 서버가 아직 파일을 준비하는 중
 */
async function downloadMedia(kind, videoUrl, title, { onProgress, signal }) {
  const baseUrls = await getApiBaseUrls();
  let lastError = null;
  for (const b of baseUrls) {
    const base = b.replace(/\/$/, '');
    onProgress(0);
    try {
      const res = await fetch(`${base}/api/download/${kind}?url=${encodeURIComponent(videoUrl)}&quality=${kind === 'video' ? 'highestvideo' : 'highestaudio'}&title=${encodeURIComponent(title)}&client=web-app`, { signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const chunks = [];
      let received = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.length;
        onProgress(received);
      }
      const blob = new Blob(chunks, { type: kind === 'video' ? 'video/mp4' : 'audio/mp4' });
      // 서버는 실패해도 200으로 끝날 수 있어, 받은 내용이 진짜 파일인지 본다
      if (!(await isLikelyMediaResponse(res, blob))) throw new Error('Invalid response');
      return new File([blob], (sanitizeFileName(title) || kind) + (kind === 'video' ? '.mp4' : '.m4a'), { type: blob.type });
    } catch (e) {
      if (signal.aborted) throw e;
      lastError = e;
      console.warn('[web-app API] Download failed for', base, e?.message);
    }
  }
  throw lastError || new Error('다운로드에 실패했습니다.');
}
