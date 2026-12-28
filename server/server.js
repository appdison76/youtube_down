const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { AsyncLocalStorage } = require('async_hooks');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const acrcloud = require('acrcloud');
const { spawn, exec } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const os = require('os');
const { pipeline } = require('stream/promises');

const execAsync = promisify(exec);

// 서버 식별 (Railway 여부)
const SERVER_NAME = process.env.RAILWAY_ENV || process.env.RAILWAY_SERVICE_NAME ? 'railway' : 'local';
const asyncLocalStorage = new AsyncLocalStorage();

// 로그 접두사: [시간] [reqId] [SERVER=x] [client=y]
function logPrefix() {
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 23);
  const store = asyncLocalStorage.getStore();
  const reqId = store?.reqId || '-';
  const client = store?.client || '-';
  return `[${ts}] [${reqId}] [SERVER=${SERVER_NAME}] [client=${client}]`;
}
const _log = console.log;
const _error = console.error;
const _warn = console.warn;
console.log = (...args) => _log(logPrefix(), ...args);
console.error = (...args) => _error(logPrefix(), ...args);
console.warn = (...args) => _warn(logPrefix(), ...args);

// ffmpeg 경로 (Windows에서 PATH 미인식 시 .env에 FFMPEG_PATH 설정)
const FFMPEG_CMD = process.env.FFMPEG_PATH || 'ffmpeg';

// ACRCloud 음악 인식 (웹앱용, 앱과 동일한 프로젝트/키 사용)
const ACRCLOUD_HOST = process.env.ACRCLOUD_HOST || 'identify-ap-southeast-1.acrcloud.com';
const ACRCLOUD_ACCESS_KEY = process.env.ACRCLOUD_ACCESS_KEY || 'b01665eac8c9b3032f229e8cb9a3e702';
const ACRCLOUD_ACCESS_SECRET = process.env.ACRCLOUD_ACCESS_SECRET || 'T4GxjwxQZ9nngfwLmyu3hy20Fp2jJGVqLI4nCvD7';
const acr = new acrcloud({
  host: ACRCLOUD_HOST,
  access_key: ACRCLOUD_ACCESS_KEY,
  access_secret: ACRCLOUD_ACCESS_SECRET,
});

// multipart/form-data 업로드 (음악 인식용 오디오 파일, 최대 10MB)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const app = express();
const PORT = process.env.PORT || 3000;

// 프록시 설정 (환경 변수에서 읽기)
// 예: PROXY_URL=http://proxy.example.com:8080 또는 PROXY_URL=socks5://proxy.example.com:1080
const PROXY_URL = process.env.PROXY_URL || process.env.YTDLP_PROXY || null;

if (PROXY_URL) {
  console.log('[Server] 프록시 사용: ' + PROXY_URL);
} else {
  console.log('[Server] 프록시 미사용 (직접 연결)');
}

// yt-dlp 실행용 Python (2026-12-17): Python 3.12 venv + 최신 yt-dlp. 없으면 시스템 python3
const YTDLP_VENV_PYTHON = require('path').join(require('os').homedir(), 'yt-dlp-venv', 'bin', 'python');
const YTDLP_PYTHON = process.env.YTDLP_PYTHON
  || (require('fs').existsSync(YTDLP_VENV_PYTHON) ? YTDLP_VENV_PYTHON : 'python3');
console.log('[Server] yt-dlp Python: ' + YTDLP_PYTHON);

// player_client 'default'면 --extractor-args 생략 (yt-dlp 기본 선택)
const playerClientArgs = (client) =>
  client === 'default' ? [] : ['--extractor-args', `youtube:player_client=${client}`];

// 2026-12-17: 영상을 임시 폴더에 받아 mp4(H.264+AAC, faststart)로 합침.
// 성공 시 { filePath, dir, elapsedMs }, 실패/시간초과 시 null, 클라이언트가 끊기면 'CLIENT_GONE'
const downloadVideoToFile = (url, maxHeight, timeoutMs, res) => new Promise((resolve) => {
  const startedAt = Date.now();
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ytdl-'));
  const args = [
    '-m', 'yt_dlp',
    '-f', `bv*[height<=${maxHeight}][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=${maxHeight}][vcodec^=avc1]+ba/b[height<=${maxHeight}]`,
    '-S', 'res,vcodec:avc',
    '--merge-output-format', 'mp4',
    '--postprocessor-args', 'Merger:-movflags +faststart',
    '--ffmpeg-location', FFMPEG_CMD === 'ffmpeg' ? (fs.existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg') : FFMPEG_CMD,
    '--no-warnings', '--no-progress', '--no-playlist',
    '--retries', '10', '--fragment-retries', '10', '--socket-timeout', '15',
    '--http-chunk-size', '10M', // 끊김 시 해당 조각만 재시도
    '-o', path.join(dir, 'video.%(ext)s'),
    url
  ];
  addProxyArgs(args);
  console.log(`[Server] [VIDEO] Downloading ${maxHeight}p to file...`);
  const proc = spawn(YTDLP_PYTHON, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  let done = false;
  const finish = (result) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    res.off('close', onClose);
    if (!result || result === 'CLIENT_GONE') {
      try { proc.kill('SIGKILL'); } catch (e) {}
      fs.rm(dir, { recursive: true, force: true }, () => {});
    }
    resolve(result);
  };
  const onClose = () => {
    console.log(`[Server] [VIDEO] Client disconnected during ${maxHeight}p download`);
    finish('CLIENT_GONE');
  };
  res.on('close', onClose);
  const timer = setTimeout(() => {
    console.warn(`[Server] [VIDEO] ${maxHeight}p download timed out after ${timeoutMs}ms → fallback`);
    finish(null);
  }, timeoutMs);
  proc.stderr.on('data', (d) => { stderr += d.toString(); });
  proc.on('error', (e) => { console.error('[Server] [VIDEO] spawn error:', e.message); finish(null); });
  proc.on('close', (code) => {
    const filePath = path.join(dir, 'video.mp4');
    if (code === 0 && fs.existsSync(filePath)) {
      finish({ filePath, dir, elapsedMs: Date.now() - startedAt });
    } else {
      console.error(`[Server] [VIDEO] ${maxHeight}p download failed (code ${code}): ${stderr.trim().split('\n').slice(-2).join(' | ')} → fallback`);
      finish(null);
    }
  });
});

// yt-dlp 인자 배열에 프록시 옵션 추가하는 헬퍼 함수
const addProxyArgs = (args) => {
  // 최신 yt-dlp는 YouTube 처리에 JS 런타임이 필요 → 서버를 실행 중인 node 사용 (2026-12-17)
  args.push('--js-runtimes', `node:${process.execPath}`);
  if (PROXY_URL) {
    args.push('--proxy', PROXY_URL);
  }
  return args;
};

// 여러 player_client를 순차적으로 시도 (봇 감지 우회)
// 매 요청마다 랜덤 순서로 시도하여 패턴 감지 방지
// 더 많은 옵션을 추가하여 차단 확률 감소
const PLAYER_CLIENTS = [
  'default',        // yt-dlp가 직접 클라이언트 선택 (2026-12-17: 강제 지정 시 'Format not available' 발생)
  'android',        // 가장 안정적으로 작동 (테스트 결과 확인)
  'ios', 
  'web'
  // 제거된 클라이언트:
  // - 'mweb': 테스트에서 실패
  // - 'tv_embedded': "This video is unavailable" 오류
  // - 'web_embedded': "This video is unavailable" 오류
  // - 'android_embedded': 403 Forbidden 오류가 자주 발생
];

// 배열을 랜덤하게 섞는 함수 (Fisher-Yates 알고리즘)
const shuffleArray = (array) => {
  const shuffled = [...array]; // 원본 배열 복사
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
};

// User-Agent 설정 (player_client에 맞게)
const getUserAgent = (client) => {
  switch (client) {
    case 'android':
      return 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
    case 'ios':
      return 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1';
    case 'web':
      return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
    default:
      return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
  }
};

console.log('[Server] Will try player_clients in order: ' + PLAYER_CLIENTS.join(' -> '));

// 제목 → 파일명 (경로 불가 문자만 제거, 한글 유지)
const sanitizeFilename = (title, ext) => {
  const s = (title || '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  const base = s || 'download';
  return base + (ext.startsWith('.') ? ext : '.' + ext);
};
// ASCII 전용 (filename="..." 폴백용, 구형 클라이언트)
const safeDownloadFilenameAscii = (title, ext) => {
  const s = (title || '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  const base = s || 'download';
  return base + (ext.startsWith('.') ? ext : '.' + ext);
};
// Content-Disposition 값: 한글 있으면 RFC 5987 (filename*=UTF-8'') 로 한글 유지
const contentDispositionAttachment = (title, ext, defaultName) => {
  if (title == null || !String(title).trim()) {
    return 'attachment; filename="' + defaultName + '"';
  }
  // 이미 퍼센트 인코딩된 문자열이 들어온 경우 한 번만 디코딩 (이중 인코딩 방지)
  let decoded = title;
  if (typeof title === 'string' && /%[0-9A-Fa-f]{2}/.test(title)) {
    try {
      decoded = decodeURIComponent(title);
    } catch (e) {
      decoded = title;
    }
  }
  const asciiName = safeDownloadFilenameAscii(decoded, ext);
  const utf8Name = sanitizeFilename(decoded, ext);
  return 'attachment; filename="' + asciiName + '"; filename*=UTF-8\'\'' + encodeURIComponent(utf8Name);
};

// 미들웨어 — 브라우저(다른 도메인/로컬)에서 API 호출 허용 (X-Client 로그용)
app.use(cors({
  origin: true,
  methods: ['GET', 'POST', 'HEAD', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Client'],
  credentials: false,
}));
app.use(express.json());

// 요청 ID + 클라이언트 식별 (AsyncLocalStorage로 이후 로그에 자동 반영)
app.use((req, res, next) => {
  const reqId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const client = req.get('X-Client') || req.query.client || 'unknown';
  req.reqId = reqId;
  req.client = client;
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || '-';
  asyncLocalStorage.run({ reqId, client }, () => {
    console.log('[Server] ' + req.method + ' ' + req.path + ' ' + ip);
    next();
  });
});

// 브라우저가 자동 요청하는 favicon → 204로 응답 (404 로그 방지)
app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

// 설치 페이지 (PRO 버전 등) — 같은 서버에서 제공
// 로컬: server/ 기준 → ../web-app/install-page | Docker: /app 기준 → web-app/install-page
const installPageDir = fs.existsSync(path.join(__dirname, 'web-app', 'install-page'))
  ? path.join(__dirname, 'web-app', 'install-page')
  : path.join(__dirname, '..', 'web-app', 'install-page');
const installPageIndex = path.join(installPageDir, 'index.html');

app.get('/install-page', (req, res) => res.redirect(301, '/install-page/'));
app.get('/install-page/', (req, res) => {
  if (!fs.existsSync(installPageIndex)) {
    return res.status(404).send('install-page 폴더가 이 서버에 없습니다. (배포 시 install-page 포함 여부 확인)');
  }
  res.sendFile(installPageIndex);
});
app.use('/install-page', express.static(installPageDir));

// 루트: API 서버 안내 (Cannot GET / 방지)
app.get('/', (req, res) => {
  const html = '<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>YouTube Downloader API</title></head>\n<body style="font-family:sans-serif;padding:2rem;max-width:600px;">\n  <h1>YouTube Downloader API</h1>\n  <p>이 서버는 API 전용입니다. 브라우저에서 직접 사용하는 페이지는 설치 페이지(install-page) 또는 앱에서 열어주세요.</p>\n  <p><a href="/health">/health</a> — 서버 상태 확인</p>\n  <p><a href="/api/tunnel-url">/api/tunnel-url</a> — 터널 URL (로컬 전용)</p>\n</body></html>';
  res.type('text/html').send(html);
});

// IP 차단 테스트 엔드포인트
app.get('/api/test-ip', async (req, res) => {
  try {
    console.log('[Server] ===== IP Block Test =====');
    
    // 간단한 YouTube URL로 테스트
    const testUrl = 'https://www.youtube.com/watch?v=jNQXAC9IVRw'; // 짧은 테스트 영상
    
    const results = [];
    
    for (const playerClient of PLAYER_CLIENTS) {
      try {
        console.log('[Server] Testing ' + playerClient + '...');
        const userAgent = getUserAgent(playerClient);
        
        // yt-dlp로 간단한 정보만 가져오기 (다운로드 없이)
        // spawn을 사용하여 인자를 안전하게 전달
        const { spawn } = require('child_process');
        
        const startTime = Date.now();
        let stdout = '';
        let stderr = '';
        
        try {
          const args = [
            '-m', 'yt_dlp',
            '--dump-json',
            '--ignore-no-formats-error', // 일부 영상 'Requested format is not available' 방지 (2026-12-06)
            '--no-warnings',
            ...playerClientArgs(playerClient),
            '--user-agent', userAgent,
            '--no-check-certificate',
            '--retries', '3',
            '--fragment-retries', '3',
            '--socket-timeout', '30',
            testUrl
          ];
          addProxyArgs(args);
          const ytdlpProcess = spawn(YTDLP_PYTHON, args, {
            stdio: ['ignore', 'pipe', 'pipe']
          });
          
          // stdout 수집
          ytdlpProcess.stdout.on('data', (data) => {
            stdout += data.toString();
          });
          
          // stderr 수집
          ytdlpProcess.stderr.on('data', (data) => {
            stderr += data.toString();
          });
          
          // 프로세스 완료 대기
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
              ytdlpProcess.kill('SIGTERM');
              reject(new Error('Timeout'));
            }, 10000);
            
            ytdlpProcess.on('close', (code) => {
              clearTimeout(timeout);
              if (code === 0) {
                resolve();
              } else {
                reject(new Error(`Process exited with code ${code}: ${stderr}`));
              }
            });
            
            ytdlpProcess.on('error', (error) => {
              clearTimeout(timeout);
              reject(error);
            });
          });
          
          const duration = Date.now() - startTime;
          results.push({
            client: playerClient,
            status: 'success',
            duration: `${duration}ms`,
            hasTitle: stdout.includes('"title"')
          });
          console.log(`[Server] ✅ ${playerClient}: Success (${duration}ms)`);
        } catch (error) {
          const duration = Date.now() - startTime;
          const errorMsg = error.message || stderr || String(error);
          const isBotError = errorMsg.includes('bot') || errorMsg.includes('Sign in');
          
          results.push({
            client: playerClient,
            status: isBotError ? 'bot_detected' : 'error',
            duration: `${duration}ms`,
            error: errorMsg.substring(0, 200) // 처음 200자만
          });
          console.log(`[Server] ❌ ${playerClient}: ${isBotError ? 'Bot detected' : 'Error'} (${duration}ms)`);
        }
      } catch (error) {
        results.push({
          client: playerClient,
          status: 'error',
          error: error.message
        });
      }
    }
    
    // 결과 요약
    const successCount = results.filter(r => r.status === 'success').length;
    const botDetectedCount = results.filter(r => r.status === 'bot_detected').length;
    const errorCount = results.filter(r => r.status === 'error').length;
    
    const summary = {
      total: PLAYER_CLIENTS.length,
      success: successCount,
      botDetected: botDetectedCount,
      errors: errorCount,
      isBlocked: botDetectedCount === PLAYER_CLIENTS.length, // 모든 client가 봇 감지되면 IP 차단 가능성
      results: results
    };
    
    console.log('[Server] Test Summary:', summary);
    
    res.json({
      message: 'IP 차단 테스트 완료',
      summary: summary,
      recommendation: summary.isBlocked 
        ? '모든 player_client가 봇 감지되었습니다. IP가 차단되었을 가능성이 높습니다. 몇 시간 후 다시 시도하거나 다른 서버를 사용하세요.'
        : successCount > 0 
        ? `${successCount}개의 player_client가 작동합니다.`
        : '일부 player_client는 작동하지만 모두 실패했습니다.'
    });
    
  } catch (error) {
    console.error('[Server] Error in IP test:', error);
    res.status(500).json({ error: '테스트 중 오류가 발생했습니다.', details: error.message });
  }
});

// 다운로드 디렉토리 생성
const DOWNLOAD_DIR = path.join(__dirname, 'downloads');
if (!fs.existsSync(DOWNLOAD_DIR)) {
  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
}

// YouTube 영상 정보 가져오기
app.post('/api/video-info', async (req, res) => {
  try {
    console.log('[Server] ===== Video info request received =====');
    console.log('[Server] Request body type:', typeof req.body);
    console.log('[Server] Request body:', req.body);
    console.log('[Server] Headers:', req.headers);
    
    // JSON 파싱 오류 처리
    if (!req.body || typeof req.body !== 'object') {
      console.error('[Server] ❌ Invalid request body:', req.body);
      return res.status(400).json({ error: '잘못된 요청 형식입니다.' });
    }
    
    const { url } = req.body;
    
    if (!url) {
      console.error('[Server] ❌ URL missing in request body');
      return res.status(400).json({ error: 'URL이 필요합니다.' });
    }

    console.log('[Server] Getting video info for:', url);
    
    // yt-dlp를 사용하여 영상 정보 가져오기
    // 여러 player_client를 시도하여 정보 가져오기
    let info = null;
    let lastError = null;
    
    for (const playerClient of PLAYER_CLIENTS) {
      try {
        console.log(`[Server] Trying to get video info with ${playerClient}...`);
        const userAgent = getUserAgent(playerClient);
        
        // spawn을 사용하여 안전하게 실행
        const { spawn } = require('child_process');
        let stdout = '';
        let stderr = '';
        
        const args = [
          '-m', 'yt_dlp',
          '--dump-json',
          '--ignore-no-formats-error', // 일부 영상 'Requested format is not available' 방지 (2026-12-06)
          '--no-warnings',
          ...playerClientArgs(playerClient),
          '--user-agent', userAgent,
          '--no-check-certificate',
          '--retries', '3',
          '--fragment-retries', '3',
          '--socket-timeout', '30',
          '--extractor-retries', '3',
          '--sleep-interval', '1',
          '--max-sleep-interval', '3',
          '--sleep-subtitles', '1',
          '--referer', 'https://www.youtube.com/',
          '--add-header', 'Accept-Language:en-US,en;q=0.9',
          '--add-header', 'Accept:text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          url
        ];
        addProxyArgs(args);
        const ytdlpProcess = spawn(YTDLP_PYTHON, args, {
          stdio: ['ignore', 'pipe', 'pipe']
        });
        
        ytdlpProcess.stdout.on('data', (data) => {
          stdout += data.toString();
        });
        
        ytdlpProcess.stderr.on('data', (data) => {
          stderr += data.toString();
        });
        
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            ytdlpProcess.kill('SIGTERM');
            reject(new Error('Timeout'));
          }, 15000);
          
          ytdlpProcess.on('close', (code) => {
            clearTimeout(timeout);
            if (code === 0) {
              resolve();
            } else {
              reject(new Error(`Process exited with code ${code}: ${stderr}`));
            }
          });
          
          ytdlpProcess.on('error', (error) => {
            clearTimeout(timeout);
            reject(error);
          });
        });
        
        info = JSON.parse(stdout);
        console.log(`[Server] ✅ Successfully got video info with ${playerClient}`);
        break; // 성공하면 중단
      } catch (error) {
        const errorMsg = error.message || stderr || String(error);
        console.log(`[Server] ❌ Failed with ${playerClient}: ${errorMsg.substring(0, 100)}`);
        lastError = error;
        
        // 봇 감지 에러가 아니면 계속 시도
        if (!errorMsg.includes('bot') && !errorMsg.includes('Sign in')) {
          continue;
        }
      }
    }
    
    if (!info) {
      throw lastError || new Error('모든 player_client로 정보를 가져올 수 없습니다.');
    }
    
    // 파일 크기 정보 추출 (filesize, filesize_approx, filesize_estimate 순으로 시도)
    // 2026-12-17: 최신 yt-dlp는 최고화질(bestvideo+bestaudio) 기준 크기를 채워 보내서 실제 다운로드 크기와 다름
    // → 앱이 이 값을 expectedSize(Content-Length)로 쓰면 다운로드가 "미완료"로 실패함. 예전처럼 null 반환 (chunked 전송)
    const filesize = null;
    
    console.log('[Server] Video info - filesize:', filesize, 'bytes');
    if (filesize) {
      console.log('[Server] Video info - filesize (MB):', (filesize / (1024 * 1024)).toFixed(2));
    }
    
    res.json({
      title: info.title,
      author: info.uploader || info.channel || '',
      thumbnail: info.thumbnail || '',
      duration: info.duration || 0,
      filesize: filesize, // 예상 파일 크기 (바이트 단위)
      formats: [] // yt-dlp는 다른 방식으로 포맷을 제공
    });
  } catch (error) {
    console.error('[Server] Error getting video info:', error);
    res.status(500).json({ error: '영상 정보를 가져오는 데 실패했습니다.' });
  }
});

// ========== 다운로드 API (웹·앱 공통) ==========
// 분기: 별도 경로/User-Agent 없음. 쿼리 title 유무로만 구분.
// - 앱: title 안 보냄 → filename video.mp4/audio.m4a (앱은 videoId로 내부 저장, 이 헤더는 참고용)
// - 웹: title 보냄 → filename 제목.mp4/제목.m4a (브라우저 저장 시 사용)
// 공통 로직 수정 시: title 없을 때 기본값 유지해야 앱 동작에 영향 없음.

// HEAD: Pre-check용, 헤더만 반환 (yt-dlp 실행 안 함 → 두 번 받는 것 방지)
app.head('/api/download/video', (req, res) => {
  const { url, expectedSize, title } = req.query;
  if (!url) return res.status(400).end();
  const n = expectedSize ? parseInt(expectedSize, 10) : null;
  const useCL = Number.isInteger(n) && n > 0;
  const h = { 'Content-Disposition': contentDispositionAttachment(title, 'mp4', 'video.mp4'), 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  if (useCL) h['Content-Length'] = n; else h['Transfer-Encoding'] = 'chunked';
  res.writeHead(200, h);
  res.end();
});
app.head('/api/download/audio', (req, res) => {
  const { url, expectedSize, title } = req.query;
  if (!url) return res.status(400).end();
  const n = expectedSize ? parseInt(expectedSize, 10) : null;
  const useCL = Number.isInteger(n) && n > 0;
  const h = { 'Content-Disposition': contentDispositionAttachment(title, 'm4a', 'audio.m4a'), 'Content-Type': 'audio/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  if (useCL) h['Content-Length'] = n; else h['Transfer-Encoding'] = 'chunked';
  res.writeHead(200, h);
  res.end();
});

// 영상 다운로드 (스트리밍)
app.get('/api/download/video', async (req, res) => {
  try {
    const { url, quality, expectedSize, title } = req.query;
    
    if (!url) {
      return res.status(400).json({ error: 'URL이 필요합니다.' });
    }

    const expectedSizeNum = expectedSize ? parseInt(expectedSize, 10) : null;
    const useContentLength = Number.isInteger(expectedSizeNum) && expectedSizeNum > 0;
    console.log('[Server] [VIDEO] expectedSize from query:', req.query.expectedSize, '→ parsed:', expectedSizeNum, 'useContentLength:', useContentLength);

    // 헤더 객체 (HEAD/GET 공통)
    const videoHeaders = {
      'Content-Disposition': contentDispositionAttachment(title, 'mp4', 'video.mp4'),
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
    };
    if (useContentLength) {
      videoHeaders['Content-Length'] = expectedSizeNum;
    } else {
      videoHeaders['Transfer-Encoding'] = 'chunked';
    }

    // HEAD 요청: 헤더만 보내고 본문 없음 → Pre-check용, yt-dlp 실행 안 함 (두 번 받는 것 방지)
    if (req.method === 'HEAD') {
      res.writeHead(200, videoHeaders);
      res.end();
      return;
    }

    // 2026-12-17: 720p(H.264) 우선. 서버에 파일로 받아 mp4로 합친 뒤 Content-Length와 함께 전송.
    // 실패하거나 시간 초과(50초) 시 아래 기존 방식(360p 스트리밍)으로 폴백.
    const hdFile = await downloadVideoToFile(url, 720, 50 * 1000, res);
    if (hdFile === 'CLIENT_GONE') return;
    if (hdFile) {
      try {
        const { size } = fs.statSync(hdFile.filePath);
        console.log(`[Server] ✅ 720p file ready: ${(size / 1024 / 1024).toFixed(1)}MB in ${hdFile.elapsedMs}ms → sending`);
        const hdHeaders = { ...videoHeaders, 'Content-Length': size };
        delete hdHeaders['Transfer-Encoding'];
        res.writeHead(200, hdHeaders);
        const stream = fs.createReadStream(hdFile.filePath);
        const cleanup = () => fs.rm(hdFile.dir, { recursive: true, force: true }, () => {});
        stream.on('close', cleanup);
        res.on('close', () => { stream.destroy(); cleanup(); });
        stream.on('error', (e) => { console.error('[Server] 720p file stream error:', e.message); res.destroy(); });
        stream.pipe(res);
        stream.on('end', () => console.log('[Server] ✅ Video stream completed with 720p file'));
        return;
      } catch (e) {
        console.error('[Server] 720p file send failed, falling back:', e.message);
        fs.rm(hdFile.dir, { recursive: true, force: true }, () => {});
        if (res.headersSent) return res.end();
      }
    }

    console.log('[Server] Downloading video:', url, 'quality:', quality, useContentLength ? `Content-Length: ${expectedSizeNum}` : 'chunked');
    // 다운로드 시작 전 지연 (패턴 감지 방지) - 더 긴 지연
    await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 2000));
    res.writeHead(200, videoHeaders);

    // android를 먼저 시도 (가장 안정적), 실패 시 나머지 랜덤 순서로 시도
    const androidFirst = ['default', ...shuffleArray(PLAYER_CLIENTS.filter(c => c !== 'default'))]; // default 먼저 (2026-12-17)
    console.log(`[Server] Trying player_clients: ${androidFirst.join(' -> ')}`);
    
    let lastError = null;
    let triedClients = [];
    
    for (const playerClient of androidFirst) {
      triedClients.push(playerClient);
      console.log(`[Server] Trying player_client: ${playerClient} (${triedClients.length}/${androidFirst.length})`);
      
      try {
        const userAgent = getUserAgent(playerClient);
        // 더 유연한 포맷 선택자: 여러 화질 옵션과 폴백 제공
        const formatSelector = 'best/bestvideo+bestaudio/best[height<=1080]/bestvideo[height<=1080]+bestaudio/best[height<=720]/bestvideo[height<=720]+bestaudio/best[height<=480]/bestvideo[height<=480]+bestaudio/worst';
        const args = [
          '-m', 'yt_dlp',
          '-f', formatSelector,
          '--merge-output-format', 'mp4',
          '--no-warnings',
          '--progress',
          ...playerClientArgs(playerClient),
          '--retries', '3',
          '--fragment-retries', '3',
          '--socket-timeout', '30',
          '--extractor-retries', '3',
          '--sleep-interval', '1',
          '--max-sleep-interval', '3',
          '--http-chunk-size', '10M',
          '--concurrent-fragments', '1',
          '--throttled-rate', '1M',
          '--user-agent', userAgent,
          '--referer', 'https://www.youtube.com/',
          '--add-header', 'Accept-Language:en-US,en;q=0.9',
          '--add-header', 'Accept:text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          '--no-check-certificate',
          '-o', '-',
          url
        ];
        addProxyArgs(args);
        const ytdlpProcess = spawn(YTDLP_PYTHON, args, {
          stdio: ['ignore', 'pipe', 'pipe']
        });
        
        let hasStarted = false;
        let isCompleted = false;
        let clientDisconnected = false;
        let isWaitingForDrain = false;
        let hasBotError = false;
        let processKilled = false;
        let startTimeout = null;
        let startResolve = null;
        let fragmentFailureCount = 0;
        const MAX_FRAGMENT_FAILURES = 3; // 3개 이상 프래그먼트 실패 시 다른 클라이언트로 전환 (403 에러 대응)
        
        // MaxListeners 경고 방지
        res.setMaxListeners(20);
        
        // 봇 감지 에러를 빠르게 감지하기 위한 Promise
        const botErrorPromise = new Promise((resolve) => {
          const stderrHandler = (data) => {
            const message = data.toString();
            
            // 다운로드 시작 감지 - [download] 메시지가 나오면 시작된 것으로 간주 (200은 첫 실제 데이터(stdout) 시에만 전송해 0/89바이트 같은 에러 응답 방지)
            if (message.includes('[download]') && !hasStarted && !hasBotError && startResolve) {
              hasStarted = true;
              if (startTimeout) {
                clearTimeout(startTimeout);
              }
              startResolve({ success: true, client: playerClient });
            }
            
            // 프래그먼트 실패 감지 (403 Forbidden 등)
            if (message.includes('fragment not found') || 
                (message.includes('Got error') && message.includes('403')) ||
                (message.includes('HTTP Error 403')) ||
                (message.includes('unable to download video data') && message.includes('403'))) {
              fragmentFailureCount++;
              console.warn(`[Server] ⚠️ ${playerClient} fragment failure count: ${fragmentFailureCount}`);
              
              // 403 Forbidden은 즉시 다른 클라이언트로 전환 (IP 차단 가능성)
              if (message.includes('403') || message.includes('Forbidden')) {
                console.error(`[Server] ❌ ${playerClient} failed: 403 Forbidden detected`);
                hasBotError = true;
                if (!processKilled) {
                  processKilled = true;
                  ytdlpProcess.kill('SIGTERM');
                }
                ytdlpProcess.stderr.removeListener('data', stderrHandler);
                resolve({ error: '403_forbidden', client: playerClient });
                return;
              }
              
              // 너무 많은 프래그먼트 실패 시 다른 클라이언트로 전환
              if (fragmentFailureCount >= MAX_FRAGMENT_FAILURES && !hasBotError) {
                console.error(`[Server] ❌ ${playerClient} failed: Too many fragment failures (${fragmentFailureCount})`);
                hasBotError = true;
                if (!processKilled) {
                  processKilled = true;
                  ytdlpProcess.kill('SIGTERM');
                }
                ytdlpProcess.stderr.removeListener('data', stderrHandler);
                resolve({ error: 'too_many_fragment_failures', client: playerClient });
                return;
              }
            }
            
            // 봇 감지 에러 확인
            if (message.includes('Sign in to confirm you\'re not a bot') || 
                (message.includes('bot') && message.includes('ERROR'))) {
              console.error(`[Server] ❌ ${playerClient} failed: Bot detection error`);
              hasBotError = true;
              if (!processKilled) {
                processKilled = true;
                ytdlpProcess.kill('SIGTERM');
              }
              ytdlpProcess.stderr.removeListener('data', stderrHandler);
              resolve({ error: 'bot_detection', client: playerClient });
              return;
            }
            
            // 포맷 에러 확인
            if (message.includes('Requested format is not available') || 
                message.includes('format is not available')) {
              console.error(`[Server] ❌ ${playerClient} failed: Format not available`);
              hasBotError = true;
              if (!processKilled) {
                processKilled = true;
                ytdlpProcess.kill('SIGTERM');
              }
              ytdlpProcess.stderr.removeListener('data', stderrHandler);
              resolve({ error: 'format_not_available', client: playerClient });
              return;
            }
            
            // 비디오 사용 불가 오류 확인
            if (message.includes('This video is unavailable') || 
                message.includes('video is unavailable') ||
                message.includes('Video unavailable')) {
              console.error(`[Server] ❌ ${playerClient} failed: Video unavailable`);
              hasBotError = true;
              if (!processKilled) {
                processKilled = true;
                ytdlpProcess.kill('SIGTERM');
              }
              ytdlpProcess.stderr.removeListener('data', stderrHandler);
              resolve({ error: 'video_unavailable', client: playerClient });
              return;
            }
            
            // 포맷을 찾을 수 없음 오류 확인
            if (message.includes('No video formats found') || 
                message.includes('No formats found')) {
              console.error(`[Server] ❌ ${playerClient} failed: No formats found`);
              hasBotError = true;
              if (!processKilled) {
                processKilled = true;
                ytdlpProcess.kill('SIGTERM');
              }
              ytdlpProcess.stderr.removeListener('data', stderrHandler);
              resolve({ error: 'no_formats_found', client: playerClient });
              return;
            }
            
            // 일반 로그
            if (message.includes('[download]') || message.includes('[info]')) {
              console.log(`[Server] yt-dlp (${playerClient}):`, message.trim());
            } else if (message.includes('ERROR') || message.includes('WARNING')) {
              console.error(`[Server] yt-dlp (${playerClient}) error:`, message.trim());
            } else {
              console.log(`[Server] yt-dlp (${playerClient}):`, message.trim());
            }
          };
          
          ytdlpProcess.stderr.on('data', stderrHandler);
        });
        
        // 성공적으로 시작되었는지 확인하기 위한 Promise
        const startPromise = new Promise((resolve) => {
          startResolve = resolve;
          let resolved = false;
          startTimeout = setTimeout(() => {
            if (!hasStarted && !hasBotError && !resolved) {
              console.log(`[Server] ⚠️ ${playerClient} did not start within 10 seconds`);
              if (!processKilled) {
                processKilled = true;
                ytdlpProcess.kill('SIGTERM');
              }
              resolved = true;
              resolve({ error: 'timeout', client: playerClient });
            }
          }, 10000); // 5초 -> 10초로 증가
          
          const stdoutHandler = (chunk) => {
            if (!hasBotError && !resolved) {
              if (!res.headersSent) {
                res.writeHead(200);
                hasStarted = true;
                if (startTimeout) {
                  clearTimeout(startTimeout);
                }
                resolved = true;
                resolve({ success: true, client: playerClient });
              }
              
              if (!res.destroyed && !clientDisconnected && !hasBotError) {
                try {
                  const canContinue = res.write(chunk);
                  if (!canContinue && !isWaitingForDrain) {
                    isWaitingForDrain = true;
                    res.once('drain', () => {
                      isWaitingForDrain = false;
                    });
                  }
                } catch (error) {
                  console.error('[Server] Error writing chunk:', error);
                  clientDisconnected = true;
                }
              }
            }
          };
          
          ytdlpProcess.stdout.on('data', stdoutHandler);
          
          ytdlpProcess.stdout.on('end', () => {
            isCompleted = true;
            if (!res.destroyed && !clientDisconnected) {
              res.end();
            }
            console.log(`[Server] ✅ Video stream completed with ${playerClient}`);
            if (startTimeout) {
              clearTimeout(startTimeout);
            }
            if (!resolved) {
              resolved = true;
              resolve({ success: true, completed: true, client: playerClient });
            }
          });
        });
        
        // 프로세스 종료 처리
        ytdlpProcess.on('error', (error) => {
          console.error(`[Server] Process error (${playerClient}):`, error);
          lastError = error;
        });
        
        ytdlpProcess.on('close', (code, signal) => {
          if (code !== 0 && code !== null && !isCompleted && !hasBotError) {
            console.log(`[Server] yt-dlp (${playerClient}) exited with code: ${code}`);
          }
        });
        
        // 봇 에러 또는 시작 중 하나가 먼저 발생
        const result = await Promise.race([botErrorPromise, startPromise]);
        
        if (result.error) {
          // 에러 발생 - 다음 client로 시도 (짧은 지연 후)
          console.log(`[Server] ⚠️ ${playerClient} failed, trying next client...`);
          lastError = new Error(`Failed with ${playerClient}: ${result.error}`);
          
          // 다음 client로 전환하기 전에 지연 (패턴 감지 방지) - 더 긴 지연
          if (triedClients.length < androidFirst.length) {
            await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 2000)); // 1~3초 랜덤 지연
          }
          continue;
        }
        
        if (result.success) {
          // 성공적으로 시작됨 - 이 client로 계속 진행
          console.log(`[Server] ✅ Successfully started with ${playerClient}`);
          
          // 클라이언트 연결 종료 시 처리
          req.on('close', () => {
            if (!clientDisconnected) {
              clientDisconnected = true;
              console.log('[Server] Client disconnected, but keeping yt-dlp process running');
            }
          });
          
          // 응답 종료 시에도 프로세스는 계속 실행
          res.on('close', () => {
            if (!isCompleted && ytdlpProcess && !ytdlpProcess.killed) {
              console.log('[Server] Response closed, but yt-dlp will continue');
            }
          });
          
          return; // 성공 - 함수 종료
        }
        
      } catch (error) {
        console.error(`[Server] Error with ${playerClient}:`, error);
        lastError = error;
        continue; // 다음 client로
      }
    }
    
    // 모든 client가 실패한 경우
    console.error('[Server] ❌ All player_clients failed');
    if (!res.headersSent) {
      res.status(500).json({ 
        error: '모든 player_client 시도가 실패했습니다.',
        triedClients: triedClients,
        lastError: lastError?.message 
      });
    }
  } catch (error) {
    console.error('[Server] Error downloading video:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: '영상 다운로드 중 오류가 발생했습니다.' });
    }
  }
});

// 오디오 다운로드 (스트리밍)
// ===== 웹앱용 음악 저장 =====
// 유튜브의 최고 음질 음악은 webm 이고, m4a 도 스트리밍용으로 쪼개진 형태라 아이폰에서 재생이 안 될 수 있다.
// 그래서 임시 폴더에 다 받은 뒤 ffmpeg 로 정식 m4a(AAC)로 정리해서 보낸다. (설치된 앱은 예전 방식 그대로)
function runTool(cmd, args, job) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    job.child = child;
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim().split('\n').pop() || `${cmd} exit ${code}`))));
  });
}

/** 끝났으면 true, 이 방식으로 못 받아 예전 방식으로 넘겨야 하면 false */
async function sendWebAudio(res, url, title) {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'melody-'));
  const job = { child: null, gone: false };
  // 받는 사람이 취소하면 하던 일을 멈춘다
  res.on('close', () => { if (!res.writableFinished) { job.gone = true; if (job.child) job.child.kill(); } });
  try {
    let source = null;
    let lastError = null;
    // m4a 를 먼저 받고, 유튜브가 m4a 만 막으면(403) 다른 형식으로 받아 아래에서 바꾼다
    const M4A_FIRST = 'bestaudio[ext=m4a]/bestaudio/best[height<=360]/best';
    const NOT_M4A = 'bestaudio[ext!=m4a]/best[height<=360]/best';
    // null = yt-dlp 가 알아서 고르는 방식
    const tries = ['android', null, 'ios', 'web'].flatMap((c) => [[c, M4A_FIRST], [c, NOT_M4A]]);
    for (const [playerClient, format] of tries) {
      if (job.gone) return true;
      if (format === NOT_M4A && !/403/.test(lastError?.message || '')) continue;
      try {
        const args = ['-m', 'yt_dlp', '-f', format, '--no-warnings', '--no-progress', '--no-playlist',
          '--retries', '3', '--fragment-retries', '3', '--socket-timeout', '30', '--http-chunk-size', '10M', '--no-check-certificate'];
        if (playerClient) args.push('--extractor-args', `youtube:player_client=${playerClient}`);
        addProxyArgs(args);
        args.push('-o', path.join(dir, 'source.%(ext)s'), '--', url);
        await runTool('python3', args, job);
        const name = (await fs.promises.readdir(dir)).find((f) => f.startsWith('source.') && !/\.(part|ytdl)$/.test(f));
        if (!name) throw new Error('받은 파일이 없습니다.');
        source = path.join(dir, name);
        console.log(`[Server] [WEB AUDIO] ${playerClient || 'default'} 로 받음: ${name}`);
        break;
      } catch (e) {
        lastError = e;
        console.warn(`[Server] [WEB AUDIO] ${playerClient || 'default'} 실패: ${e.message}`);
      }
    }
    if (job.gone) return true;
    if (!source) throw lastError;

    let target = path.join(dir, 'audio.m4a');
    const convert = (codec) => runTool(FFMPEG_CMD, ['-v', 'error', '-y', '-i', source, '-vn', '-map', '0:a:0', ...codec, '-movflags', '+faststart', target], job);
    // m4a 는 음질 그대로 정리만 하고, 다른 형식이면 AAC 로 바꾼다
    const toAac = ['-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '160k'];
    if (/\.(m4a|mp4)$/.test(source)) {
      await convert(['-c:a', 'copy', '-f', 'ipod']).catch((e) => { if (job.gone) throw e; return convert(toAac); });
    } else if ((await fs.promises.stat(source)).size > 30 * 1024 * 1024) {
      // 아주 긴 모음곡은 바꾸는 동안 접속이 끊길 수 있어(Cloudflare 100초) 받은 그대로 보낸다
      target = source;
    } else {
      await convert(toAac);
    }
    if (job.gone) return true;

    const { size } = await fs.promises.stat(target);
    res.writeHead(200, {
      'Content-Disposition': contentDispositionAttachment(title, 'm4a', 'audio.m4a'),
      'Content-Type': 'audio/mp4',
      'Content-Length': size,
      'Cache-Control': 'no-cache',
    });
    await pipeline(fs.createReadStream(target), res);
    console.log(`[Server] [WEB AUDIO] 완료: ${size} bytes`);
    return true;
  } catch (e) {
    if (job.gone) return true;
    console.error('[Server] [WEB AUDIO] 실패:', e.message);
    if (!res.headersSent) return false;
    res.destroy();
    return true;
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

app.get('/api/download/audio', async (req, res) => {
  try {
    console.log('[Server] ===== Audio download request received =====');
    console.log('[Server] Query params:', req.query);
    console.log('[Server] Full URL:', req.url);
    
    const { url, quality, expectedSize, title } = req.query;
    
    if (!url) {
      console.error('[Server] ❌ URL missing in query params');
      return res.status(400).json({ error: 'URL이 필요합니다.' });
    }

    const expectedSizeNum = expectedSize ? parseInt(expectedSize, 10) : null;
    const useContentLength = Number.isInteger(expectedSizeNum) && expectedSizeNum > 0;
    console.log('[Server] [AUDIO] expectedSize from query:', req.query.expectedSize, '→ parsed:', expectedSizeNum, 'useContentLength:', useContentLength);

    // 헤더 객체 (HEAD/GET 공통)
    const audioHeaders = {
      'Content-Disposition': contentDispositionAttachment(title, 'm4a', 'audio.m4a'),
      'Content-Type': 'audio/mp4',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
    };
    if (useContentLength) {
      audioHeaders['Content-Length'] = expectedSizeNum;
    } else {
      audioHeaders['Transfer-Encoding'] = 'chunked';
    }

    // HEAD 요청: 헤더만 보내고 본문 없음 → Pre-check용, yt-dlp 실행 안 함 (두 번 받는 것 방지)
    if (req.method === 'HEAD') {
      res.writeHead(200, audioHeaders);
      res.end();
      return;
    }

    if (req.query.client === 'web-app' && await sendWebAudio(res, String(url), title)) return;

    console.log('[Server] Downloading audio:', url, 'quality:', quality, useContentLength ? `Content-Length: ${expectedSizeNum}` : 'chunked');
    // 다운로드 시작 전 지연 (패턴 감지 방지) - 더 긴 지연
    await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 2000));
    res.writeHead(200, audioHeaders);

    // yt-dlp를 사용하여 오디오 다운로드 및 스트리밍
    // Railway 서버 환경을 고려한 더 유연한 포맷 선택
    // Railway의 클라우드 IP는 YouTube에서 제한을 받을 수 있어 여러 폴백 옵션 제공
    // 오디오 전용 포맷 우선 시도 (용량 절약)
    // 포맷 선택자 우선순위:
    // 1. bestaudio (모든 오디오 포맷) - 최우선
    // 2. bestaudio[ext=m4a] (M4A 오디오, 가장 작은 용량)
    // 3. bestaudio[ext=opus] (Opus 오디오, 작은 용량)
    // 4. bestaudio[ext=webm] (WebM 오디오)
    // 5. bestaudio[ext=mp3] (MP3 오디오)
    // 주의: 오디오만 선택 시 일부 영상에서 "format not available" 오류 발생 가능
    //       하지만 스트리밍 모드에서 --extract-audio가 제대로 작동하지 않으므로
    //       오디오만 포맷을 우선 시도하고, 실패 시에만 비디오+오디오로 폴백
    //       비디오+오디오 폴백 시에는 용량이 크지만 안정성을 위해 필요
    // 다운로드 성공을 최우선으로 하는 포맷 선택자
    // 오디오만 포맷을 빠르게 시도하되, 실패 시 즉시 비디오+오디오로 폴백
    // 포맷 선택자 우선순위:
    // 1. 오디오만 포맷 (최소한으로 시도, 용량 절약)
    // 2. 비디오+오디오 폴백 (240p → 360p → 480p → 720p → 최고품질)
    //    반드시 받을 수 있도록 보장 (다운로드 성공이 최우선)
    let formatSelector = 'bestaudio/best[height<=240]/bestvideo[height<=240]+bestaudio/best[height<=360]/bestvideo[height<=360]+bestaudio/best[height<=480]/bestvideo[height<=480]+bestaudio/best[height<=720]/bestvideo[height<=720]+bestaudio/best';
    
    // android를 먼저 시도 (가장 안정적), 실패 시 나머지 랜덤 순서로 시도
    const androidFirst = ['default', ...shuffleArray(PLAYER_CLIENTS.filter(c => c !== 'default'))]; // default 먼저 (2026-12-17)
    console.log(`[Server] Trying player_clients: ${androidFirst.join(' -> ')}`);
    
    let lastError = null;
    let triedClients = [];
    
    for (const playerClient of androidFirst) {
      triedClients.push(playerClient);
      console.log(`[Server] Trying player_client: ${playerClient} (${triedClients.length}/${androidFirst.length})`);
      
      try {
        const userAgent = getUserAgent(playerClient);
        const args = [
          '-m', 'yt_dlp',
          '-f', formatSelector,
          '--no-warnings',
          '--progress',
          ...playerClientArgs(playerClient),
          '--retries', '3',
          '--fragment-retries', '3',
          '--socket-timeout', '30',
          '--extractor-retries', '3',
          '--sleep-interval', '1',
          '--max-sleep-interval', '3',
          '--http-chunk-size', '10M',
          '--concurrent-fragments', '1',
          '--throttled-rate', '1M',
          '--user-agent', userAgent,
          '--referer', 'https://www.youtube.com/',
          '--add-header', 'Accept-Language:en-US,en;q=0.9',
          '--add-header', 'Accept:text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          '--no-check-certificate',
          '--no-playlist',
          // 스트리밍 모드에서는 --extract-audio가 제대로 작동하지 않을 수 있음
          // 대신 포맷 선택자를 더 엄격하게 하여 오디오만 받도록 시도
          // 비디오+오디오로 폴백 시에도 오디오만 추출하려면
          // 임시 파일로 저장 후 추출하는 방식이 필요하지만, 스트리밍에서는 복잡함
          // 따라서 포맷 선택자를 더 엄격하게 수정
          '-o', '-',
          url
        ];
        addProxyArgs(args);
        const ytdlpProcess = spawn(YTDLP_PYTHON, args, {
          stdio: ['ignore', 'pipe', 'pipe']
        });
        
        let hasStarted = false;
        let isCompleted = false;
        let clientDisconnected = false;
        let isWaitingForDrain = false;
        let hasBotError = false;
        let processKilled = false;
        let startTimeout = null;
        let startResolve = null;
        let fragmentFailureCount = 0;
        const MAX_FRAGMENT_FAILURES = 3; // 3개 이상 프래그먼트 실패 시 다른 클라이언트로 전환 (403 에러 대응)
        
        // MaxListeners 경고 방지
        res.setMaxListeners(20);
        
        // 봇 감지 에러를 빠르게 감지하기 위한 Promise
        const botErrorPromise = new Promise((resolve) => {
          const stderrHandler = (data) => {
            const message = data.toString();
            
            // 다운로드 시작 감지 - [download] 메시지가 나오면 시작된 것으로 간주 (200은 첫 실제 데이터(stdout) 시에만 전송해 0/89바이트 같은 에러 응답 방지)
            if (message.includes('[download]') && !hasStarted && !hasBotError && startResolve) {
              hasStarted = true;
              if (startTimeout) {
                clearTimeout(startTimeout);
              }
              startResolve({ success: true, client: playerClient });
            }
            
            // 프래그먼트 실패 감지 (403 Forbidden 등)
            if (message.includes('fragment not found') || 
                (message.includes('Got error') && message.includes('403')) ||
                (message.includes('HTTP Error 403')) ||
                (message.includes('unable to download video data') && message.includes('403'))) {
              fragmentFailureCount++;
              console.warn(`[Server] ⚠️ ${playerClient} fragment failure count: ${fragmentFailureCount}`);
              
              // 403 Forbidden은 즉시 다른 클라이언트로 전환 (IP 차단 가능성)
              if (message.includes('403') || message.includes('Forbidden')) {
                console.error(`[Server] ❌ ${playerClient} failed: 403 Forbidden detected`);
                hasBotError = true;
                if (!processKilled) {
                  processKilled = true;
                  ytdlpProcess.kill('SIGTERM');
                }
                ytdlpProcess.stderr.removeListener('data', stderrHandler);
                resolve({ error: '403_forbidden', client: playerClient });
                return;
              }
              
              // 너무 많은 프래그먼트 실패 시 다른 클라이언트로 전환
              if (fragmentFailureCount >= MAX_FRAGMENT_FAILURES && !hasBotError) {
                console.error(`[Server] ❌ ${playerClient} failed: Too many fragment failures (${fragmentFailureCount})`);
                hasBotError = true;
                if (!processKilled) {
                  processKilled = true;
                  ytdlpProcess.kill('SIGTERM');
                }
                ytdlpProcess.stderr.removeListener('data', stderrHandler);
                resolve({ error: 'too_many_fragment_failures', client: playerClient });
                return;
              }
            }
            
            // 봇 감지 에러 확인
            if (message.includes('Sign in to confirm you\'re not a bot') || 
                (message.includes('bot') && message.includes('ERROR'))) {
              console.error(`[Server] ❌ ${playerClient} failed: Bot detection error`);
              hasBotError = true;
              if (!processKilled) {
                processKilled = true;
                ytdlpProcess.kill('SIGTERM');
              }
              ytdlpProcess.stderr.removeListener('data', stderrHandler);
              resolve({ error: 'bot_detection', client: playerClient });
              return;
            }
            
            // 포맷 에러 확인
            if (message.includes('Requested format is not available') || 
                message.includes('format is not available')) {
              console.error(`[Server] ❌ ${playerClient} failed: Format not available`);
              hasBotError = true;
              if (!processKilled) {
                processKilled = true;
                ytdlpProcess.kill('SIGTERM');
              }
              ytdlpProcess.stderr.removeListener('data', stderrHandler);
              resolve({ error: 'format_not_available', client: playerClient });
              return;
            }
            
            // 비디오 사용 불가 오류 확인
            if (message.includes('This video is unavailable') || 
                message.includes('video is unavailable') ||
                message.includes('Video unavailable')) {
              console.error(`[Server] ❌ ${playerClient} failed: Video unavailable`);
              hasBotError = true;
              if (!processKilled) {
                processKilled = true;
                ytdlpProcess.kill('SIGTERM');
              }
              ytdlpProcess.stderr.removeListener('data', stderrHandler);
              resolve({ error: 'video_unavailable', client: playerClient });
              return;
            }
            
            // 포맷을 찾을 수 없음 오류 확인
            if (message.includes('No video formats found') || 
                message.includes('No formats found')) {
              console.error(`[Server] ❌ ${playerClient} failed: No formats found`);
              hasBotError = true;
              if (!processKilled) {
                processKilled = true;
                ytdlpProcess.kill('SIGTERM');
              }
              ytdlpProcess.stderr.removeListener('data', stderrHandler);
              resolve({ error: 'no_formats_found', client: playerClient });
              return;
            }
            
            // 일반 로그
            if (message.includes('[download]') || message.includes('[info]')) {
              console.log(`[Server] yt-dlp (${playerClient}):`, message.trim());
            } else if (message.includes('ERROR') || message.includes('WARNING')) {
              console.error(`[Server] yt-dlp (${playerClient}) error:`, message.trim());
            } else {
              console.log(`[Server] yt-dlp (${playerClient}):`, message.trim());
            }
          };
          
          ytdlpProcess.stderr.on('data', stderrHandler);
        });
        
        // 성공적으로 시작되었는지 확인하기 위한 Promise
        const startPromise = new Promise((resolve) => {
          startResolve = resolve;
          let resolved = false;
          startTimeout = setTimeout(() => {
            if (!hasStarted && !hasBotError && !resolved) {
              console.log(`[Server] ⚠️ ${playerClient} did not start within 10 seconds`);
              if (!processKilled) {
                processKilled = true;
                ytdlpProcess.kill('SIGTERM');
              }
              resolved = true;
              resolve({ error: 'timeout', client: playerClient });
            }
          }, 10000); // 5초 -> 10초로 증가
          
          const stdoutHandler = (chunk) => {
            if (!hasBotError && !resolved) {
              if (!res.headersSent) {
                res.writeHead(200);
                hasStarted = true;
                if (startTimeout) {
                  clearTimeout(startTimeout);
                }
                resolved = true;
                resolve({ success: true, client: playerClient });
              }
              
              if (!res.destroyed && !clientDisconnected && !hasBotError) {
                try {
                  const canContinue = res.write(chunk);
                  if (!canContinue && !isWaitingForDrain) {
                    isWaitingForDrain = true;
                    res.once('drain', () => {
                      isWaitingForDrain = false;
                    });
                  }
                } catch (error) {
                  console.error('[Server] Error writing chunk:', error);
                  clientDisconnected = true;
                }
              }
            }
          };
          
          ytdlpProcess.stdout.on('data', stdoutHandler);
          
          ytdlpProcess.stdout.on('end', () => {
            isCompleted = true;
            if (!res.destroyed && !clientDisconnected) {
              res.end();
            }
            console.log(`[Server] ✅ Audio stream completed with ${playerClient}`);
            if (startTimeout) {
              clearTimeout(startTimeout);
            }
            if (!resolved) {
              resolved = true;
              resolve({ success: true, completed: true, client: playerClient });
            }
          });
        });
        
        // 프로세스 종료 처리
        ytdlpProcess.on('error', (error) => {
          console.error(`[Server] Process error (${playerClient}):`, error);
          lastError = error;
        });
        
        ytdlpProcess.on('close', (code, signal) => {
          if (code !== 0 && code !== null && !isCompleted && !hasBotError) {
            console.log(`[Server] yt-dlp (${playerClient}) exited with code: ${code}`);
          }
        });
        
        // 봇 에러 또는 시작 중 하나가 먼저 발생
        const result = await Promise.race([botErrorPromise, startPromise]);
        
        if (result.error) {
          // 에러 발생 - 다음 client로 시도 (짧은 지연 후)
          console.log(`[Server] ⚠️ ${playerClient} failed, trying next client...`);
          lastError = new Error(`Failed with ${playerClient}: ${result.error}`);
          
          // 다음 client로 전환하기 전에 지연 (패턴 감지 방지) - 더 긴 지연
          if (triedClients.length < androidFirst.length) {
            await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 2000)); // 1~3초 랜덤 지연
          }
          continue;
        }
        
        if (result.success) {
          // 성공적으로 시작됨 - 이 client로 계속 진행
          console.log(`[Server] ✅ Successfully started with ${playerClient}`);
          
          // 클라이언트 연결 종료 시 처리
          req.on('close', () => {
            if (!clientDisconnected) {
              clientDisconnected = true;
              console.log('[Server] Client disconnected, but keeping yt-dlp process running');
            }
          });
          
          // 응답 종료 시에도 프로세스는 계속 실행
          res.on('close', () => {
            if (!isCompleted && ytdlpProcess && !ytdlpProcess.killed) {
              console.log('[Server] Response closed, but yt-dlp will continue');
            }
          });
          
          return; // 성공 - 함수 종료
        }
        
      } catch (error) {
        console.error(`[Server] Error with ${playerClient}:`, error);
        lastError = error;
        continue; // 다음 client로
      }
    }
    
    // 모든 client가 실패한 경우
    console.error('[Server] ❌ All player_clients failed');
    if (!res.headersSent) {
      res.status(500).json({ 
        error: '모든 player_client 시도가 실패했습니다.',
        triedClients: triedClients,
        lastError: lastError?.message 
      });
    }
  } catch (error) {
    console.error('[Server] Error downloading audio:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: '오디오 다운로드 중 오류가 발생했습니다.' });
    }
  }
});

// YouTube 검색 API (메모리 캐싱 포함)
const searchCache = new Map();
const CACHE_TTL = 1000 * 60 * 60; // 1시간
const MAX_CACHE_SIZE = 1000; // 최대 캐시 항목 수

// YouTube 자동완성 API 캐시
const autocompleteCache = new Map();
const AUTOCOMPLETE_CACHE_TTL = 1000 * 60 * 30; // 30분 (자동완성은 더 짧게)
const MAX_AUTOCOMPLETE_CACHE_SIZE = 500; // 최대 캐시 항목 수

// 일일 제한 (IP별 카운트 관리)
const dailyLimitMap = new Map(); // { ip: { count: number, date: string } }
const DAILY_LIMIT = process.env.DAILY_LIMIT ? parseInt(process.env.DAILY_LIMIT) : 100; // 환경 변수 또는 기본값 100회

// IP 주소 추출
const getClientIP = (req) => {
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || 
         req.connection.remoteAddress || 
         req.socket.remoteAddress ||
         'unknown';
};

// 한국 시간(KST, UTC+9) 기준으로 오늘 날짜 가져오기
const getTodayDate = () => {
  const now = new Date();
  // UTC 시간에 9시간 추가 (한국 시간)
  const kstTime = new Date(now.getTime() + (9 * 60 * 60 * 1000));
  return kstTime.toISOString().split('T')[0]; // YYYY-MM-DD
};

/** YouTube watch/shorts URL에서 videoId 추출 */
function extractYouTubeVideoIdFromLink(link) {
  if (!link || typeof link !== 'string') return null;
  try {
    const u = new URL(link);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\//, '').split('/')[0];
      return id && /^[a-zA-Z0-9_-]{6,}$/.test(id) ? id : null;
    }
    if (host.includes('youtube.com')) {
      if (u.pathname === '/watch') {
        const v = u.searchParams.get('v');
        return v && /^[a-zA-Z0-9_-]{6,}$/.test(v) ? v : null;
      }
      const shorts = u.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]+)/);
      if (shorts) return shorts[1];
    }
  } catch (_) {
    return null;
  }
  return null;
}

/** Serper 동영상 결과 한 건 → YouTube Data API v3 search item 형태 */
function serperRowToYoutubeSearchItem(row) {
  const link = row.link || row.url;
  const videoId = extractYouTubeVideoIdFromLink(link);
  if (!videoId) return null;
  const title = row.title || '';
  const channelTitle = row.channel || row.source || row.channelTitle || '';
  const description = row.snippet || row.description || '';
  let publishedAt = new Date().toISOString();
  if (row.date) {
    const d = new Date(row.date);
    if (!Number.isNaN(d.getTime())) publishedAt = d.toISOString();
  }
  const thumb =
    row.imageUrl ||
    row.thumbnailUrl ||
    row.thumbnail ||
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  return {
    kind: 'youtube#searchResult',
    etag: '',
    id: { kind: 'youtube#video', videoId },
    snippet: {
      publishedAt,
      channelId: row.channelId || '',
      title,
      description,
      channelTitle,
      thumbnails: {
        default: { url: thumb },
        medium: { url: thumb },
        high: { url: thumb },
      },
    },
  };
}

/** Serper rows → YouTube searchListResponse 호환 JSON */
function buildYoutubeSearchListFromSerperRows(rows, maxResults) {
  const cap = Math.min(Math.max(1, Number(maxResults) || 20), 50);
  const items = [];
  for (const row of rows || []) {
    const it = serperRowToYoutubeSearchItem(row);
    if (it) items.push(it);
    if (items.length >= cap) break;
  }
  return {
    kind: 'youtube#searchListResponse',
    etag: '',
    items,
    pageInfo: { totalResults: items.length, resultsPerPage: items.length },
  };
}

function isYoutubeQuotaOrBlockedError(httpStatus, errorMessage) {
  if (httpStatus === 403 || httpStatus === 429) return true;
  const m = String(errorMessage || '').toLowerCase();
  return (
    m.includes('quota') ||
    m.includes('quota exceeded') ||
    m.includes('daily limit') ||
    m.includes('exceeded')
  );
}

/**
 * Serper Google Videos API → YouTube searchListResponse 형태.
 * /videos 404 시 google.serper.dev/search + type:videos 시도.
 */
async function fetchSerperAsYoutubeSearchList(q, maxResults, serperApiKey) {
  const num = Math.min(Math.max(1, Number(maxResults) || 20), 100);
  const body = { q: q.trim(), num };
  const gl = (process.env.SERPER_GL || '').trim();
  const hl = (process.env.SERPER_HL || '').trim();
  if (gl) body.gl = gl;
  if (hl) body.hl = hl;

  const post = (url, json) =>
    fetch(url, {
      method: 'POST',
      headers: {
        'X-API-KEY': serperApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(json),
    });

  let res = await post('https://google.serper.dev/videos', body);
  let data = await res.json().catch(() => ({}));

  if (res.status === 404) {
    res = await post('https://google.serper.dev/search', { ...body, type: 'videos' });
    data = await res.json().catch(() => ({}));
  }

  if (!res.ok) {
    const msg =
      data.message ||
      data.error ||
      (typeof data === 'string' ? data : JSON.stringify(data)).slice(0, 400);
    return { ok: false, status: res.status, message: msg || 'Serper 요청 실패' };
  }

  let rows = Array.isArray(data.videos) ? data.videos : [];
  if (rows.length === 0 && Array.isArray(data.organic)) {
    rows = data.organic.filter(
      (o) => o.link && /youtube\.com\/(watch\?|shorts\/)|youtu\.be\//.test(o.link)
    );
  }

  const payload = buildYoutubeSearchListFromSerperRows(rows, maxResults);
  if (!payload.items.length) {
    return { ok: false, status: 502, message: 'Serper 결과에 유튜브 영상이 없습니다.' };
  }
  return { ok: true, payload };
}

app.post('/api/search', async (req, res) => {
  try {
    const { q, maxResults = 20 } = req.body;

    if (!q || q.trim() === '') {
      return res.status(400).json({ error: '검색어가 필요합니다.' });
    }

    const searchKey = `${q.toLowerCase().trim()}_${maxResults}`;

    const cached = searchCache.get(searchKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      console.log('[Server] Cache hit for:', q);
      return res.json(cached.data);
    }

    const clientIP = getClientIP(req);
    const today = getTodayDate();
    const limitData = dailyLimitMap.get(clientIP);

    if (limitData) {
      if (limitData.date !== today) {
        dailyLimitMap.set(clientIP, { count: 1, date: today });
        console.log('[Server] Daily limit reset for IP:', clientIP, 'Date:', today);
      } else {
        if (limitData.count >= DAILY_LIMIT) {
          console.log('[Server] Daily limit exceeded for IP:', clientIP, 'Count:', limitData.count);
          return res.status(429).json({
            error: 'DAILY_LIMIT_EXCEEDED',
            message:
              '오늘의 검색 요청 횟수가 모두 소진되었습니다. 다운로드 화면을 이용하여 유튜브 영상을 가져오기하세요.',
          });
        }
        limitData.count++;
      }
    } else {
      dailyLimitMap.set(clientIP, { count: 1, date: today });
    }

    const youtubeApiKey = process.env.YOUTUBE_API_KEY;
    const serperApiKey = process.env.SERPER_API_KEY || '';
    const n = Math.min(Number(maxResults) || 20, 50);

    const quotaExceededResponse = () =>
      res.status(429).json({
        error: 'DAILY_LIMIT_EXCEEDED',
        message:
          '오늘의 검색 요청 횟수가 모두 소진되었습니다. 다운로드 화면을 이용하여 유튜브 영상을 가져오기하세요. (코드: 88)',
      });

    let data;
    let searchSource = 'youtube';

    if (youtubeApiKey) {
      console.log(
        '[Server] Searching YouTube for:',
        q,
        'IP:',
        clientIP,
        'Count:',
        dailyLimitMap.get(clientIP).count
      );
      const ytUrl =
        `https://www.googleapis.com/youtube/v3/search?` +
        `part=snippet&type=video&q=${encodeURIComponent(q.trim())}&` +
        `maxResults=${n}&key=${youtubeApiKey}`;
      const response = await fetch(ytUrl);
      const errorBody = await response.json().catch(() => ({}));
      const errorMessage = errorBody.error?.message || errorBody.message || '';

      if (response.ok) {
        data = errorBody;
        searchSource = 'youtube';
      } else {
        console.error('[Server] YouTube API error status:', response.status);
        console.error('[Server] YouTube API error body:', JSON.stringify(errorBody, null, 2));
        if (isYoutubeQuotaOrBlockedError(response.status, errorMessage) && serperApiKey) {
          console.log('[Server] YouTube blocked/quota; trying Serper fallback');
          const sr = await fetchSerperAsYoutubeSearchList(q, n, serperApiKey);
          if (sr.ok) {
            data = sr.payload;
            searchSource = 'serper';
          } else {
            console.error('[Server] Serper fallback failed:', sr.status, sr.message);
            return quotaExceededResponse();
          }
        } else if (isYoutubeQuotaOrBlockedError(response.status, errorMessage)) {
          return quotaExceededResponse();
        } else {
          return res.status(response.status).json({
            error: errorMessage || '검색에 실패했습니다.',
          });
        }
      }
    } else if (serperApiKey) {
      console.log('[Server] YOUTUBE_API_KEY unset; Serper-only search');
      const sr = await fetchSerperAsYoutubeSearchList(q, n, serperApiKey);
      if (!sr.ok) {
        console.error('[Server] Serper search failed:', sr.status, sr.message);
        return res.status(sr.status >= 400 && sr.status < 600 ? sr.status : 502).json({
          error: sr.message || '검색에 실패했습니다.',
        });
      }
      data = sr.payload;
      searchSource = 'serper';
    } else {
      console.error('[Server] Neither YOUTUBE_API_KEY nor SERPER_API_KEY is set');
      return res.status(500).json({ error: 'YouTube API 키가 설정되지 않았습니다.' });
    }

    searchCache.set(searchKey, {
      data,
      timestamp: Date.now(),
    });

    if (searchCache.size > MAX_CACHE_SIZE) {
      const firstKey = searchCache.keys().next().value;
      searchCache.delete(firstKey);
    }

    console.log('[Server] Search completed, source:', searchSource, 'cache size:', searchCache.size);
    res.json(data);
  } catch (error) {
    console.error('[Server] Search error:', error);
    res.status(500).json({ error: '검색 중 오류가 발생했습니다.' });
  }
});

// webm/ogg → wav 변환 (ffmpeg 있으면 사용, ACRCloud가 webm 미지원일 수 있음)
function convertToWavWithFfmpeg(inputBuffer) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(FFMPEG_CMD, [
      '-i', 'pipe:0',
      '-vn', '-acodec', 'pcm_s16le', '-ar', '44100', '-ac', '1',
      '-f', 'wav', 'pipe:1',
    ], { stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks = [];
    ffmpeg.stdout.on('data', (chunk) => chunks.push(chunk));
    ffmpeg.stdout.on('end', () => resolve(Buffer.concat(chunks)));
    ffmpeg.on('error', reject);
    ffmpeg.stderr.on('data', () => {});
    ffmpeg.stdin.write(inputBuffer);
    ffmpeg.stdin.end();
  });
}

// raw PCM s16le 44.1kHz mono (Shazam RapidAPI용, 최대 ~500KB 사용)
function convertToPcmS16le(inputBuffer) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(FFMPEG_CMD, [
      '-i', 'pipe:0',
      '-vn', '-acodec', 'pcm_s16le', '-ar', '44100', '-ac', '1',
      '-f', 's16le', 'pipe:1',
    ], { stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks = [];
    ffmpeg.stdout.on('data', (chunk) => chunks.push(chunk));
    ffmpeg.stdout.on('end', () => resolve(Buffer.concat(chunks)));
    ffmpeg.on('error', reject);
    ffmpeg.stderr.on('data', () => {});
    ffmpeg.stdin.write(inputBuffer);
    ffmpeg.stdin.end();
  });
}

// Shazam RapidAPI 1순위 시도 (앱과 동일 2중화: Shazam → ACRCloud). RAPIDAPI_KEY 없으면 스킵.
async function tryShazamRapidApi(audioBuffer) {
  const apiKey = process.env.RAPIDAPI_KEY || process.env.SHAZAM_RAPIDAPI_KEY;
  if (!apiKey) return null;
  try {
    const pcm = await convertToPcmS16le(audioBuffer);
    const maxBytes = 500000;
    const snippet = pcm.length > maxBytes ? pcm.subarray(0, maxBytes) : pcm;
    const base64 = snippet.toString('base64');
    const res = await fetch('https://shazam.p.rapidapi.com/songs/v2/detect', {
      method: 'POST',
      headers: {
        'x-rapidapi-host': 'shazam.p.rapidapi.com',
        'x-rapidapi-key': apiKey,
        'content-type': 'text/plain',
      },
      body: base64,
    });
    if (!res.ok) {
      console.warn('[Server] Shazam RapidAPI non-OK:', res.status);
      return null;
    }
    const data = await res.json();
    const track = data?.track || data?.matches?.[0]?.track;
    const title = track?.title || track?.heading?.title || track?.heading?.subtitle;
    const subtitle = track?.subtitle || track?.heading?.subtitle || track?.heading?.title;
    if (!title) return null;
    const body = {
      title: String(title),
      artist: subtitle ? String(subtitle) : '',
      album: track?.sections?.[0]?.metadata?.[0]?.text || '',
    };
    console.log('[Server] Recognize (Shazam):', body.title, '-', body.artist);
    return body;
  } catch (e) {
    console.warn('[Server] Shazam RapidAPI failed:', e?.message || e);
    return null;
  }
}

// 음악 인식 API (앱과 동일 2중화: Shazam 1순위 → ACRCloud 2순위)
app.post('/api/recognize', upload.single('audio'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({ error: '오디오 파일이 필요합니다.' });
    }
    const rawBuffer = req.file.buffer;
    const mimetype = (req.file.mimetype || '').toLowerCase();
    console.log('[Server] Recognize: received audio, size:', rawBuffer.length, 'mimetype:', mimetype);

    // 1순위: Shazam — webm 직접 PCM 변환 (1단계, 품질 유지)
    console.log('[Server] Trying Shazam RapidAPI...');
    const shazamResult = await tryShazamRapidApi(rawBuffer);
    if (shazamResult) {
      return res.json(shazamResult);
    }
    console.log('[Server] Shazam no result, trying ACRCloud...');

    // 2순위: ACRCloud — webm 미지원이므로 WAV 변환 후 전송
    let acrBuffer = rawBuffer;
    if (mimetype.includes('webm') || mimetype.includes('ogg')) {
      try {
        acrBuffer = await convertToWavWithFfmpeg(rawBuffer);
        console.log('[Server] Recognize: converted to wav for ACRCloud, size:', acrBuffer.length);
      } catch (e) {
        console.warn('[Server] Recognize: ffmpeg conversion failed, trying raw buffer:', e?.message);
      }
    }

    let result;
    try {
      result = await acr.identify(acrBuffer);
    } catch (acrError) {
      console.error('[Server] ACRCloud identify error:', acrError?.message || acrError);
      const msg = (acrError?.message || String(acrError)) || '';
      // No result (DB에 해당 음악 없음) — 앱과 동일하게 처리
      if (msg.includes('1001') || msg.includes('No result') || msg.includes('no result')) {
        return res.status(404).json({ error: '음악을 찾을 수 없습니다.', code: 1001 });
      }
      return res.status(502).json({ error: '음악 인식에 실패했습니다.' });
    }

    if (!result || typeof result !== 'object') {
      return res.status(502).json({ error: '음악 인식 결과가 올바르지 않습니다.' });
    }

    const status = result.status;
    const code = status && status.code;
    if (code !== 0) {
      const message = (status && status.msg) || 'No result';
      if (code === 1001 || String(message).toLowerCase().includes('no result')) {
        console.log('[Server] ACRCloud: no result (1001)');
        return res.status(404).json({ error: '음악을 찾을 수 없습니다.', code: 1001 });
      }
      return res.status(502).json({ error: '음악 인식에 실패했습니다.', code });
    }

    const metadata = result.metadata;
    if (!metadata || !metadata.music || !Array.isArray(metadata.music) || metadata.music.length === 0) {
      console.log('[Server] ACRCloud: no result (1001)');
      return res.status(404).json({ error: '음악을 찾을 수 없습니다.', code: 1001 });
    }

    const first = metadata.music[0];
    const artists = first.artists;
    const artistName = Array.isArray(artists) && artists.length > 0 && artists[0].name
      ? artists[0].name
      : '';
    const albumObj = first.album;
    const albumName = (albumObj && albumObj.name) || '';

    const body = {
      title: first.title || '',
      artist: artistName,
      album: albumName,
    };
    console.log('[Server] ACRCloud: success —', body.title, '-', body.artist);
    res.json(body);
  } catch (error) {
    console.error('[Server] Recognize error:', error);
    res.status(500).json({ error: '음악 인식 중 오류가 발생했습니다.' });
  }
});

// YouTube 자동완성 API
app.post('/api/autocomplete', async (req, res) => {
  try {
    const { q } = req.body;
    
    if (!q || q.trim() === '') {
      return res.status(400).json({ error: '검색어가 필요합니다.' });
    }

    const query = q.trim().toLowerCase();
    const cacheKey = query;
    
    // 캐시 확인
    const cached = autocompleteCache.get(cacheKey);
    if (cached && (Date.now() - cached.timestamp) < AUTOCOMPLETE_CACHE_TTL) {
      console.log('[Server] Autocomplete cache hit for:', q);
      return res.json(cached.data);
    }

    // YouTube Autocomplete API 호출 (무료, API 키 불필요)
    console.log('[Server] Fetching autocomplete for:', q);
    const autocompleteUrl = `https://suggestqueries.google.com/complete/search?client=youtube&ds=yt&q=${encodeURIComponent(q.trim())}`;
    console.log('[Server] Autocomplete URL:', autocompleteUrl);
    
    let response;
    try {
      response = await fetch(autocompleteUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'application/json',
        }
      });
      console.log('[Server] Autocomplete API response status:', response.status);
    } catch (fetchError) {
      console.error('[Server] Fetch error:', fetchError);
      console.error('[Server] Fetch error message:', fetchError.message);
      console.error('[Server] Fetch error stack:', fetchError?.stack);
      throw new Error(`YouTube Autocomplete API 호출 실패: ${fetchError.message}`);
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      console.error('[Server] Autocomplete API error status:', response.status);
      console.error('[Server] Autocomplete API error body:', errorText);
      return res.status(response.status).json({ error: '자동완성에 실패했습니다.' });
    }

    // 응답을 텍스트로 먼저 읽기 (JSONP 형식일 수 있음)
    const textResponse = await response.text();
    console.log('[Server] Autocomplete API raw response (first 200 chars):', textResponse.substring(0, 200));
    
    let suggestions = [];
    
    try {
      // JSONP 형식 파싱: window.google.ac.h([query, [suggestions...], ...])
      // 정규식으로 함수 호출 내부의 배열 추출
      const jsonpMatch = textResponse.match(/window\.google\.ac\.h\(\[(.*)\]\)/s);
      
      if (jsonpMatch) {
        // 함수 호출 내부의 배열 부분만 추출
        const arrayStart = textResponse.indexOf('[');
        const arrayEnd = textResponse.lastIndexOf(']');
        
        if (arrayStart !== -1 && arrayEnd !== -1) {
          const arrayString = textResponse.substring(arrayStart, arrayEnd + 1);
          const data = JSON.parse(arrayString);
          
          // 응답 형식: [query, [suggestions...], ...]
          // suggestions는 [["term", 0, [512]], ...] 형식
          if (Array.isArray(data) && data.length >= 2 && Array.isArray(data[1])) {
            // 각 제안에서 첫 번째 요소(제안어)만 추출
            suggestions = data[1]
              .filter(item => Array.isArray(item) && item.length > 0)
              .map(item => item[0])
              .filter(term => typeof term === 'string');
            
            console.log('[Server] Extracted suggestions count:', suggestions.length);
          }
        }
      } else {
        // 순수 JSON 형식인지 시도
        const data = JSON.parse(textResponse);
        if (Array.isArray(data) && data.length >= 2 && Array.isArray(data[1])) {
          suggestions = data[1]
            .filter(item => Array.isArray(item) && item.length > 0)
            .map(item => item[0])
            .filter(term => typeof term === 'string');
        }
      }
    } catch (parseError) {
      console.error('[Server] Failed to parse autocomplete response:', parseError);
      console.error('[Server] Raw response (first 500 chars):', textResponse.substring(0, 500));
      // 에러가 나도 빈 배열 반환 (치명적이지 않음)
      return res.json([]);
    }
    
    if (suggestions.length === 0) {
      console.warn('[Server] No suggestions extracted from response');
    }
    
    // 캐시 저장
    autocompleteCache.set(cacheKey, {
      data: suggestions,
      timestamp: Date.now()
    });

    // 캐시 크기 제한 (메모리 관리)
    if (autocompleteCache.size > MAX_AUTOCOMPLETE_CACHE_SIZE) {
      // 가장 오래된 항목 제거 (FIFO)
      const firstKey = autocompleteCache.keys().next().value;
      autocompleteCache.delete(firstKey);
    }

    console.log('[Server] Autocomplete completed, cache size:', autocompleteCache.size);
    res.json(suggestions);
  } catch (error) {
    console.error('[Server] Autocomplete error:', error);
    console.error('[Server] Autocomplete error message:', error.message);
    console.error('[Server] Autocomplete error stack:', error.stack);
    console.error('[Server] Autocomplete error name:', error.name);
    
    // 더 자세한 에러 정보 반환 (개발용)
    res.status(500).json({ 
      error: '자동완성 중 오류가 발생했습니다.',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// ShazamKit Developer Token (앱에서 Shazam 1순위 인식용)
// 1) SHAZAM_DEVELOPER_TOKEN 있으면 그대로 반환 (수동 갱신 시)
// 2) 없으면 SHAZAM_P8_CONTENT + SHAZAM_KEY_ID + SHAZAM_TEAM_ID 로 호출 시마다 생성 (만료 체크 불필요)
let shazamTokenCache = { token: null, expiresAt: 0 };
const SHAZAM_TOKEN_CACHE_MS = 60 * 60 * 1000; // 1시간 캐시

function generateShazamToken() {
  const jwt = require('jsonwebtoken');
  const keyId = process.env.SHAZAM_KEY_ID || process.env.KEY_ID;
  const teamId = process.env.SHAZAM_TEAM_ID || process.env.TEAM_ID;
  let privateKey = process.env.SHAZAM_P8_CONTENT;
  if (!privateKey && process.env.SHAZAM_P8_PATH) {
    try {
      privateKey = fs.readFileSync(process.env.SHAZAM_P8_PATH, 'utf8');
    } catch (e) {
      return null;
    }
  }
  if (!privateKey || !keyId || !teamId) return null;
  const now = Math.floor(Date.now() / 1000);
  const expSec = Number(process.env.SHAZAM_TOKEN_EXPIRE_SEC) || 15777000; // 6개월
  return jwt.sign(
    { iss: teamId, iat: now, exp: now + expSec },
    privateKey,
    { algorithm: 'ES256', header: { alg: 'ES256', kid: keyId } }
  );
}

app.get('/api/shazam-token', (req, res) => {
  const manual = process.env.SHAZAM_DEVELOPER_TOKEN;
  if (manual) {
    return res.json({ token: manual });
  }
  const now = Date.now();
  if (shazamTokenCache.token && shazamTokenCache.expiresAt > now) {
    return res.json({ token: shazamTokenCache.token });
  }
  const token = generateShazamToken();
  if (!token) {
    return res.status(404).json({ error: 'Shazam token not configured. Set SHAZAM_DEVELOPER_TOKEN or SHAZAM_P8_CONTENT+KEY_ID+TEAM_ID.' });
  }
  shazamTokenCache = { token, expiresAt: now + SHAZAM_TOKEN_CACHE_MS };
  res.json({ token });
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Railway 등에서 컨테이너 중지 시 SIGTERM 전달 → 정상 종료로 처리 (npm 에러 로그 완화)
function shutdown(signal) {
  console.log(`[Server] ${signal} received, shutting down...`);
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Railway 전용: 직접 실행 시에만 listen (server_local에서 require 시 listen 안 함)
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] YouTube Downloader Server running on port ${PORT}`);
    console.log(`[Server] Accessible at http://localhost:${PORT}`);
    console.log(`[Server] 📋 환경 변수: YOUTUBE_API_KEY ${process.env.YOUTUBE_API_KEY ? '✅ set' : '❌ not set'}, DAILY_LIMIT ${DAILY_LIMIT}`);
  });
}

module.exports = { app, PORT, DAILY_LIMIT };
