import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { translations } from '../locales/translations';
import MediaStoreModule from '../modules/MediaStoreModule';
import { refreshLibrary, songsIn } from './musicLibrary';
import { addToPlaylists, createPlaylist } from './playlistService';
import { noteUse } from './usage';

/** 다른 음악 앱이 내보낸 재생목록(m3u, m3u8, 삼성뮤직의 smpl)을 읽어 우리 노래와 맞춘다 */

const SAMSUNG_LIKED = /^(!#SamsungMusic_favorites|FavoriteList#\d)/; // 삼성뮤직의 찜. 옛 삼성뮤직은 뒤의 이름을 썼다
const fold = (text) => (text || '').normalize('NFC').toLowerCase();
const LIKED_NAMES = new Set(Object.values(translations).map((t) => fold(t.tabFavorites)));
/** 저장소 이름을 뺀 폴더와 파일 이름. 폰마다 앞부분이 다르다 */
const place = (path) => fold(path).replace(/\\/g, '/').replace(/^file:\/\//, '').replace(/^\/(storage\/emulated\/\d+|storage\/[^/]+|sdcard|mnt\/sdcard)\//, '').replace(/^(\.?\.?\/)+/, '');
const nameOf = (path) => path.split('/').pop();

/** 파일 내용에서 노래 파일의 위치들을 담긴 순서대로 */
export const readEntries = (text) => {
  const body = (text || '').replace(/^\uFEFF/, '').trim();
  if (body.startsWith('{')) {
    try {
      return (JSON.parse(body).members || []).slice().sort((a, b) => a.order - b.order).map((m) => m.info).filter(Boolean);
    } catch (error) {
      console.warn('[phonePlaylists] smpl', error);
      return [];
    }
  }
  return body.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => {
    if (!l.startsWith('file:')) return l;
    try { return decodeURIComponent(l); } catch { return l; }
  });
};

/** 노래를 빨리 찾는 표. 노래가 수천 곡이면 만드는 데 오래 걸려서 노래 목록마다 한 번만 만든다 */
const tables = new WeakMap();
const tableOf = (songs) => {
  if (!tables.has(songs)) tables.set(songs, { find: finder(songs), byUri: new Map(songs.flatMap((s) => s.copies.map((uri) => [uri, s]))) });
  return tables.get(songs);
};

/** 파일 위치로 노래를 찾는다. 폴더가 바뀌었으면 이름이 같은 파일이 하나뿐일 때만 그것으로 본다 */
const finder = (songs) => {
  const byPlace = new Map();
  const byName = new Map();
  songs.forEach((song) => song.paths.forEach((path) => {
    const p = place(path);
    byPlace.set(p, song);
    const name = nameOf(p);
    byName.set(name, byName.has(name) && byName.get(name) !== song ? null : song);
  }));
  return (p) => byPlace.get(p) || byName.get(nameOf(p)) || null;
};

const unique = (songs) => [...new Set(songs.filter(Boolean))];

/** 가져올 수 있는 모양으로. total = 원래 담긴 수, have = 이미 똑같이 가져왔는지, adds = 이미 가져온 목록에 새로 더해질 수(처음이면 0) */
const toList = (id, name, entries, members, { songs, playlists }, t) => {
  const { find, byUri } = tableOf(songs);
  const places = entries.map(place);
  const fromText = unique(places.map(find));
  const fromPhone = unique(members.map((uri) => byUri.get(uri)));
  const found = fromText.length >= fromPhone.length ? fromText : fromPhone;
  // 같은 노래의 사본은 하나로 세고, 우리에게 없는 노래만 모자란 것으로 센다
  const missing = found === fromText
    ? new Set(places.filter((p) => !find(p))).size
    : Math.max(0, new Set(places).size - new Set(members).size);
  const liked = SAMSUNG_LIKED.test(name);
  const title = liked ? t.tabFavorites : name.trim();
  // 찜은 앱 언어에 따라 이름이 달라서, 다른 언어로 가져온 것도 같은 목록으로 본다
  const same = playlists.find((p) => fold(p.playlist_name.trim()) === fold(title))
    || (liked && playlists.find((p) => LIKED_NAMES.has(fold(p.playlist_name.trim()))));
  const shown = same && liked ? same.playlist_name.trim() : title;
  const now = same ? new Set(songsIn(same.playlist_id, songs).map((s) => s.id)) : null;
  const adds = now ? found.filter((s) => !now.has(s.id)).length : 0;
  return {
    id,
    name: shown,
    songs: found,
    total: found.length + missing,
    sameId: same?.playlist_id || null,
    have: !!now && !adds,
    adds,
  };
};

const LIST_FILE = /\.(m3u8?|smpl)(\.(json|txt|bin))?$/i; // 폰에 따라 뒤에 하나가 더 붙기도 한다
const Folder = FileSystem.StorageAccessFramework;
const FOLDER_KEY = '@playlists:folder';
// 삼성뮤직이 내보내는 곳. 처음 여는 자리일 뿐이라 없어도 된다
const SAMSUNG_FOLDER = 'content://com.android.externalstorage.documents/document/primary%3ADownload%2FSamsungMusic%2FPlaylists';

/** 내보낸 폴더를 봐도 되는지 묻는다. 삼성뮤직의 파일(smpl)은 폴더를 허용받아야만 읽을 수 있다. 한 번 허용하면 다음부터 저절로 읽는다 */
export const askPlaylistFolder = async () => {
  const answer = await Folder.requestDirectoryPermissionsAsync(SAMSUNG_FOLDER);
  if (!answer.granted) return false;
  await AsyncStorage.setItem(FOLDER_KEY, answer.directoryUri);
  return true;
};

/** 허용받은 폴더에 있는 재생목록 파일들 */
const readFolder = async () => {
  const folder = await AsyncStorage.getItem(FOLDER_KEY);
  if (!folder) return [];
  const files = await MediaStoreModule.readTextFolder(folder, LIST_FILE.source).catch((error) => {
    console.warn('[phonePlaylists] folder', error); // 폴더가 없어졌거나 허용이 풀렸다
    return [];
  });
  return dropOldCopies(files.map(({ fileName, changedAt, text }) => ({ name: fileName.replace(LIST_FILE, ''), changedAt, songs: [], entries: readEntries(text) })));
};

/** 삼성뮤직은 다시 내보낼 때마다 「이름 (1)」, 「이름 (2)」를 새로 만든다. 노래가 절반 넘게 겹치면 같은 목록으로 보고 가장 새것만 원래 이름으로 남긴다 */
const dropOldCopies = (files) => {
  const byName = new Map(files.map((f) => [f.name, f]));
  const kept = new Map();
  files.forEach((f) => {
    const original = byName.get(f.name.replace(/ \(\d+\)$/, ''));
    const first = new Set(original?.entries);
    const shared = f.entries.filter((e) => first.has(e)).length;
    const isCopy = original && original !== f && shared * 2 >= Math.max(first.size, f.entries.length);
    const name = isCopy ? original.name : f.name;
    const old = kept.get(name);
    if (!old || f.changedAt > old.changedAt) kept.set(name, { ...f, name, id: `folder-${name}` });
  });
  return [...kept.values()];
};

/** 저절로 찾은 재생목록. 내보낸 폴더에 있는데 가져올 노래가 없는 것은 왜 없는지 알 수 있게 맨 뒤에 둔다(songs 가 비어 있다) */
export const findPhonePlaylists = async (library, t) => {
  const start = Date.now();
  const [phone, folder] = await Promise.all([MediaStoreModule.getPhonePlaylists(), readFolder()]);
  const read = Date.now();
  const found = [...folder, ...phone.map((p) => ({ ...p, id: `phone-${p.id}`, entries: readEntries(p.text) }))]
    .sort((a, b) => b.changedAt - a.changedAt)
    .map((p) => toList(p.id, p.name, p.entries, p.songs, library, t));
  const names = new Set();
  const isNew = (p) => {
    const key = fold(p.name); // 여러 번 내보냈으면 가장 새것만
    if (!p.name || names.has(key)) return false;
    names.add(key);
    return true;
  };
  const usable = found.filter((p) => p.songs.length && isNew(p));
  console.log('[phonePlaylists] read', read - start, 'ms, match', Date.now() - read, 'ms, lists', found.length);
  return [...usable, ...found.filter((p) => !p.songs.length && p.id.startsWith('folder-') && isNew(p))];
};

/** 직접 고른 파일들. assets = expo-document-picker 가 준 것 */
export const readPlaylistFiles = async (assets, library, t) => {
  const lists = [];
  for (const file of assets) {
    if (!LIST_FILE.test(file.name || '') || file.size > 5_000_000) continue;
    const text = await FileSystem.readAsStringAsync(file.uri);
    const list = toList(`file-${file.name}`, file.name.replace(LIST_FILE, ''), readEntries(text), [], library, t);
    if (list.songs.length) lists.push(list);
  }
  return lists;
};

/** 고른 재생목록을 우리 것으로. 같은 이름이 있으면 거기에 없는 노래만 더한다 */
export const importPlaylists = async (lists) => {
  for (const list of [...lists].reverse()) { // 새 목록이 위로 가므로 뒤에서부터 만든다
    const id = list.sameId || await createPlaylist(list.name);
    await addToPlaylists(list.songs.map((s) => s.id), [id]);
  }
  noteUse('playlist');
  await refreshLibrary();
};
