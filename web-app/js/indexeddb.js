// IndexedDB 관리: 담은 영상(library), 찾은 기록(history), 그룹(groups)
const DB_NAME = 'melodysnap';
const DB_VERSION = 2; // v2: history, groups 추가 (기존 library 데이터는 그대로 유지)
const STORE_NAME = 'library';
const HISTORY_STORE = 'history';
const GROUP_STORE = 'groups';
const MAX_HISTORY = 200;

let db = null;
let dbOpening = null;

function initDB() {
    if (db) return Promise.resolve(db);
    if (dbOpening) return dbOpening;
    dbOpening = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onerror = () => { dbOpening = null; reject(request.error); };
        request.onblocked = () => console.warn('[DB] 다른 탭이 이전 버전을 쓰고 있어 기다리는 중');
        request.onsuccess = () => {
            db = request.result;
            db.onversionchange = () => { db.close(); db = null; dbOpening = null; };
            resolve(db);
        };
        request.onupgradeneeded = (event) => {
            const d = event.target.result;
            if (!d.objectStoreNames.contains(STORE_NAME)) {
                const store = d.createObjectStore(STORE_NAME, { keyPath: 'id' });
                store.createIndex('type', 'type', { unique: false });
                store.createIndex('timestamp', 'timestamp', { unique: false });
            }
            if (!d.objectStoreNames.contains(HISTORY_STORE)) {
                d.createObjectStore(HISTORY_STORE, { keyPath: 'id', autoIncrement: true });
            }
            if (!d.objectStoreNames.contains(GROUP_STORE)) {
                d.createObjectStore(GROUP_STORE, { keyPath: 'id', autoIncrement: true });
            }
        };
    });
    return dbOpening;
}

/** 저장소 하나에 요청 하나를 보내고 결과를 돌려준다 */
async function dbRequest(storeName, mode, makeRequest) {
    const d = await initDB();
    return new Promise((resolve, reject) => {
        const tx = d.transaction([storeName], mode);
        const request = makeRequest(tx.objectStore(storeName));
        if (mode === 'readonly') request.onsuccess = () => resolve(request.result);
        else tx.oncomplete = () => resolve(request.result);
        tx.onerror = tx.onabort = () => reject(tx.error || request.error);
    });
}

const byNewest = (a, b) => (b.timestamp || 0) - (a.timestamp || 0);

// 담은 영상 (timestamp를 넘기면 유지: 되돌리기, 그룹 변경 때 순서가 바뀌지 않게)
async function addItem(item) {
    const saved = { ...item, timestamp: item.timestamp || Date.now() };
    await dbRequest(STORE_NAME, 'readwrite', s => s.put(saved));
    return saved;
}
const removeItem = (id) => dbRequest(STORE_NAME, 'readwrite', s => s.delete(id));
const getItem = (id) => dbRequest(STORE_NAME, 'readonly', s => s.get(id));
const hasItem = async (id) => !!(await getItem(id));
async function getAllItems(filter = 'all') {
    const items = await dbRequest(STORE_NAME, 'readonly', s => s.getAll());
    return items.filter(i => filter === 'all' || i.type === filter).sort(byNewest);
}

// 찾은 기록
async function addHistory(song) {
    await dbRequest(HISTORY_STORE, 'readwrite', s => s.add({ ...song, timestamp: Date.now() }));
    const old = (await getHistory()).slice(MAX_HISTORY);
    for (const h of old) await removeHistory(h.id);
}
const getHistory = async () => (await dbRequest(HISTORY_STORE, 'readonly', s => s.getAll())).sort(byNewest);
const removeHistory = (id) => dbRequest(HISTORY_STORE, 'readwrite', s => s.delete(id));
const clearHistory = () => dbRequest(HISTORY_STORE, 'readwrite', s => s.clear());

// 그룹 (담은 영상의 groupIds 배열로 연결)
const getGroups = () => dbRequest(GROUP_STORE, 'readonly', s => s.getAll());
const addGroup = (name) => dbRequest(GROUP_STORE, 'readwrite', s => s.add({ name, timestamp: Date.now() }));
async function deleteGroup(id) {
    for (const item of await getAllItems()) {
        if ((item.groupIds || []).includes(id)) {
            await addItem({ ...item, groupIds: item.groupIds.filter(g => g !== id) });
        }
    }
    await dbRequest(GROUP_STORE, 'readwrite', s => s.delete(id));
}
