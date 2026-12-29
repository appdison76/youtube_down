import { translations } from './translations';

// 화면 밖(알림, 타이머, 공유창)에서도 지금 선택된 언어의 문구를 쓰기 위한 곳.
// LanguageContext가 언어가 정해지거나 바뀔 때마다 알려준다.
let current = 'ko';

export const setTextLanguage = (language) => {
  current = translations[language] ? language : 'ko';
};

export const texts = () => translations[current] || translations.ko;

export const getTextLanguage = () => current;
