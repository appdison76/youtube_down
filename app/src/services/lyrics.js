import { Linking } from 'react-native';
import { noteUse } from './usage';

/** 가사는 저작권 때문에 앱에 담지 않고 검색 결과를 연다 */
const WORDS = {
  ko: ['가사', '가사 해석'],
  en: ['lyrics', 'lyrics English translation'],
  ja: ['歌詞', '歌詞 和訳'],
  zh: ['歌词', '歌词 中文翻译'],
};

const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;
const KANA = /[\u3040-\u30ff]/;
const HAN = /[\u4e00-\u9fff]/;

/** 앱 언어와 다른 나라 노래로 보이는지. 제목과 가수 이름의 글자로만 짐작한다 */
export const isForeignSong = ({ title, artist }, language) => {
  const text = `${title || ''} ${artist || ''}`;
  if (language === 'ko') return !HANGUL.test(text);
  if (language === 'ja') return !KANA.test(text) && !(HAN.test(text) && !HANGUL.test(text));
  if (language === 'zh') return !HAN.test(text) || KANA.test(text) || HANGUL.test(text);
  return HANGUL.test(text) || KANA.test(text) || HAN.test(text);
};

export const openLyrics = (song, language, translated = false) => {
  noteUse(translated ? 'lyrics-tr' : 'lyrics');
  const word = (WORDS[language] || WORDS.en)[translated ? 1 : 0];
  const query = [song.title, song.artist, word].filter(Boolean).join(' ');
  return Linking.openURL(`https://www.google.com/search?q=${encodeURIComponent(query)}`);
};
