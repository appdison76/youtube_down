import { Share } from 'react-native';
import { noteUse } from './usage';

/** 이 앱을 받는 곳 */
const APP_URL = 'https://melodysnap-app.mediacommercelab.com/web-app/install-page/';

/** 찾은 노래나 영상과 앱 받는 주소를 함께 보낸다 */
export const shareSong = async ({ title, artist, videoId, isVideo }, t) => {
  const lines = [isVideo ? t.shareVideoHead : t.shareSongHead, [title, artist].filter(Boolean).join(' - ')];
  if (videoId) lines.push(`https://youtu.be/${videoId}`);
  lines.push('', t.shareSongTail, APP_URL);
  noteUse('share');
  await Share.share({ message: lines.join('\n') });
};
