/** 듣기만 하면 저절로 모이는 재생목록. song.plays = 최근 한 달에 들은 횟수, song.lastPlayed = 마지막으로 들은 때(없으면 0) */
const DAY = 24 * 3600_000;
const MAX = 50;

const LISTS = {
  autoMost: (songs) => songs.filter((s) => s.plays > 0).sort((a, b) => b.plays - a.plays || b.lastPlayed - a.lastPlayed),
  autoRecent: (songs) => songs.filter((s) => s.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed),
  autoAdded: (songs) => [...songs].sort((a, b) => b.addedAt - a.addedAt),
  // 들은 지 오래된 노래부터. 한 번도 안 들은 노래가 먼저 나온다
  autoForgotten: (songs, before = Date.now() - 30 * DAY) => songs.filter((s) => s.addedAt < before && s.lastPlayed < before)
    .sort((a, b) => a.lastPlayed - b.lastPlayed || a.addedAt - b.addedAt),
};

export const AUTO_LISTS = [
  { id: 'autoMost', icon: 'flame-outline', color: '#9B3BE0' },
  { id: 'autoRecent', icon: 'time-outline', color: '#3565F0' },
  { id: 'autoAdded', icon: 'add-circle-outline', color: '#1C8F74' },
  { id: 'autoForgotten', icon: 'hourglass-outline', color: '#B0702A' },
];

export const autoList = (id, songs) => LISTS[id](songs).slice(0, MAX);
