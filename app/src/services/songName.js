/** 영상 제목에서 노래 제목과 가수를 골라낸다. 글자만 보고 짐작하는 것이라 다 맞지는 않는다 */

// 괄호 안이 이런 말이면 노래 이름이 아니다. 리믹스, 라이브처럼 다른 노래가 되는 말은 남긴다
const JUNK = /official|oficial|video|비디오|audio|오디오|visual|lyric|가사|자막|해석|번역|뮤비|\bm\/?v\b|\b4k\b|\bhd\b|歌詞|歌词/i;
const KEEP = /remix|cover|커버|live|라이브|inst|ver\b|version|버전/i;
const TAIL = [
  /\s+(?:official|oficial)\s+(?:music\s+|lyrics?\s+)?(?:video|audio|m\/?v)(?:\s+\d{4})?$/i,
  /\s+(?:music\s+)?video\s+oficial$/i,
  /\s+(?:music\s+video|lyrics?\s+video|m\/v|mv|뮤직비디오|뮤비)$/i,
];

const MAX_ARTIST = 40; // 이보다 길면 가수 이름이 아니라 영상 설명이다

const tidy = (text) => text.replace(/\s+/g, ' ').replace(/^[\s\-–—|·,_]+|[\s\-–—|·,_]+$/g, '').trim();
const same = (a, b) => a.replace(/[\s.]/g, '').toLowerCase() === b.replace(/[\s.]/g, '').toLowerCase();

const cleanTitle = (raw) => {
  let s = raw;
  // 「가수 - 제목 | 방송 이름」의 뒷부분. 파일 이름에서는 | 가 _ 로 바뀌어 있다
  s = s.replace(/^(.+?\s[-–—]\s.+?)\s+[|｜_]\s.*$/, '$1').replace(/^(.+?\s[-–—]\s[^|｜]+)[|｜].*$/, '$1');
  s = s.replace(/[([【「][^()[\]【】「」]*[)\]】」]/g, (part) => (JUNK.test(part) && !KEEP.test(part) ? ' ' : part));
  s = s.replace(/(^|\s)#[^\s#]+/g, ' ');
  s = tidy(s);
  TAIL.forEach((r) => { s = s.replace(r, ''); });
  return tidy(s) || tidy(raw);
};

/** title = 영상 제목이나 파일 이름, author = 올린 채널 이름(모르면 빈칸) → { title, artist } */
export const songName = (title, author = '') => {
  const name = cleanTitle(title || '');
  const channel = tidy((author || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/, ''));
  if (/-\s*Topic$/i.test(author || '')) return { title: name, artist: channel }; // 유튜브가 만든 공식 음원

  const split = name.match(/^(.+?)\s+[-–—]\s+(.+)$/) // 가수 - 제목
    || name.match(/^([^'"‘“]+?)\s+['‘"“](.+?)['’"”](?:\s.*)?$/) // 가수 '제목'
    || name.match(/^([^「『]+?)\s*[「『](.+?)[」』]/)
    || name.match(/^([^_]+?)\s_\s([^_]+)$/); // 가수 _ 제목
  if (split) {
    const [a, b] = [tidy(split[1]), tidy(split[2])];
    if (a.length > MAX_ARTIST) return { title: name, artist: channel };
    if (a && b) return channel && same(channel, b) ? { title: a, artist: b } : { title: b, artist: a };
  }
  return { title: name, artist: channel };
};

const VIDEO_ID = /_([\w-]{11})(?:\s*\(\d+\))?$/;

/** 우리 앱이 폰에 넣어 둔 파일 이름 끝의 영상 번호. 아니면 null */
export const videoIdOf = (fileName) => {
  const id = (fileName || '').replace(/\.[^.]+$/, '').match(VIDEO_ID)?.[1];
  return id && (/\d/.test(id) || /[a-z][A-Z]/.test(id)) ? id : null;
};

/** 폰에 있는 파일 이름을 제목으로 쓸 때 영상 번호와 같은 이름에 붙은 (1), -1 을 뗀다 */
export const plainFileName = (name) => {
  const s = (videoIdOf(`${name}.m4a`) ? name.replace(VIDEO_ID, '') : name.replace(/\s*\(\d{1,2}\)$|(?<=\S)-\d$/, '')).trim();
  return /\S_\S/.test(s) && !s.includes(' ') ? s.replace(/_+/g, ' ').trim() : s;
};
