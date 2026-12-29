/**
 * PikaLab - Profile Module
 * ユーザープロフィールの永続化・管理
 */

import { STORAGE_KEY, STORAGE_KEY_LEGACY, AVATAR_ICON_MAP, AVATAR_EMOJI_MAP, BADGE_DEFINITIONS, RECENT_MAX, RANK_THRESHOLDS, TIMING, APP_DEFINITIONS } from './constants.js';
import { normalizeProfileName } from './profile-name.mjs';
import { countVisitedLabs } from './visit-metrics.mjs';

// --- ユーザープロフィール（内部状態） ---
const _defaultProfile = {
    name: 'ゲスト',
    avatar: 'face',
    // 既存保存形式との互換性のためキー名はbadgesのまま。Lab IDは「初回訪問スタンプ」を表す。
    badges: [],
    loginCount: 0,
    recentApps: [],
    darkMode: false,
    textSize: 'normal',      // 新規追加: テキストサイズ設定
    reduceMotion: false,     // 新規追加: 動きを減らすモード設定
    volumeDb: -20,           // 新規追加: 音量（デシベル値）設定
    isMuted: false,          // 新規追加: ミュート設定
    playCounts: {},          // アプリ別起動回数（習熟度・完了数ではない）
    lastMissionClearedDate: '' // 既存互換キー: 最後にデイリーLabチェックインした日付(YYYY-MM-DD)
};

// 配列・オブジェクトを共有すると、初期プロフィールの記録が次の復元へ混入する。
function createDefaultProfile() {
    return { ..._defaultProfile, badges: [], recentApps: [], playCounts: {} };
}
const _userProfile = createDefaultProfile();
let profileUpdateDepth = 0;
let profileSavePending = false;
let profileReadUnavailable = false;
let temporaryProfile = false;
let canonicalWasStored = false;
const preferenceKeys = new Set(['darkMode', 'textSize', 'reduceMotion', 'volumeDb', 'isMuted']);
const dirtyPreferences = new Set();
let lastLocalRecordSnapshot = null;
let pendingRecentVisits = [];
let profileInvalidated = false;
let profileRemovalObserverBound = false;

// 記録の読取→変更→保存を同じオリジンのタブ間で直列化する。
// Web Locks非対応環境では従来の同期保存と保存直前の差分反映を維持する。
const PROFILE_LOCK = 'pikalab-profile-v1';
const VISIT_EPOCH = 'visitEpochV1';
const VISIT_APPLIED = 'visitAppliedV1';
const VISIT_JOURNAL_PREFIX = 'pikalab_visit_pending_v1:';
const isUuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function hasProfileLocks() {
    try {
        return typeof window !== 'undefined' && typeof navigator !== 'undefined' && window.navigator === navigator
            && typeof navigator.locks?.request === 'function' && typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            && typeof localStorage.key === 'function';
    } catch { return false; }
}
let profileEpoch = null;
let profileEpochStored = false;
let legacyEpochWitness = null;
let pendingVisitIntents = [];
const unjournaledFields = new Set();
let lastVisitOrder = 0;
let saveQueued = false;
let lastProfileWork = Promise.resolve(true);

function queueProfileWork(work) {
    try {
        lastProfileWork = navigator.locks.request(PROFILE_LOCK, { mode: 'exclusive' }, work).catch(error => {
            saveQueued = false;
            console.error('Failed to lock profile:', error);
            return false;
        });
    } catch (error) {
        saveQueued = false;
        console.error('Failed to request profile lock:', error);
        lastProfileWork = Promise.resolve(false);
    }
    return lastProfileWork;
}

export function waitForProfileReady() {
    return lastProfileWork;
}

function verifyProfileEpoch(current) {
    if (!hasProfileLocks() || !current) return true;
    const saved = current[VISIT_EPOCH];
    if (profileEpochStored && saved !== profileEpoch) {
        // 旧版が同じ現行キーを直接更新して世代欄を落とすことがある。
        // 削除→新規作成と混同しないため、世代欄が消えた直接更新をstorageイベントで観測した場合だけ受理。
        if (saved === undefined) return legacyEpochWitness !== null && !profileInvalidated;
        profileInvalidated = true;
        return false;
    }
    if (saved !== undefined && !isUuid(saved)) return false;
    if (isUuid(saved)) {
        profileEpoch = saved;
        profileEpochStored = true;
        legacyEpochWitness = null;
    }
    return true;
}

const recordKeys = ['name', 'avatar', 'badges', 'loginCount', 'recentApps', 'playCounts', 'lastMissionClearedDate'];
const sameRecord = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function snapshotLocalRecords() {
    return JSON.stringify(Object.fromEntries(Object.entries(_userProfile).filter(([key]) => !preferenceKeys.has(key))));
}

/** 初回に記録を読めない状態と、本人が選んだ一時利用を区別する。 */
export function isProfileReadUnavailable() {
    return profileReadUnavailable && !temporaryProfile;
}

export function isTemporaryProfile() {
    return temporaryProfile;
}

/** 保存しない一時利用は読み込み失敗画面から選んだときだけ始める。 */
export function beginTemporaryProfile() {
    if (!isProfileReadUnavailable()) return false;
    temporaryProfile = true;
    dirtyPreferences.clear();
    pendingRecentVisits = [];
    pendingVisitIntents = [];
    unjournaledFields.clear();
    Object.assign(_userProfile, createDefaultProfile());
    return true;
}
const _appUrlById = new Map(
    APP_DEFINITIONS
        .filter(app => app && typeof app.id === 'string' && typeof app.url === 'string' && app.url && app.url !== '#')
        .map(app => [app.id, app.url.trim()])
);
const _launchableAppIds = new Set(_appUrlById.keys());

/**
 * 最近使ったアプリの保存データを検証
 * id と url の対応関係が定義と一致するものだけ許可する
 */
function isValidRecentApp(item) {
    if (!item || typeof item !== 'object') return false;
    if (typeof item.id !== 'string') return false;
    if (typeof item.url !== 'string') return false;

    const normalizedId = item.id.trim();
    const normalizedUrl = item.url.trim();
    if (!normalizedId || !normalizedUrl) return false;

    const expectedUrl = _appUrlById.get(normalizedId);
    return expectedUrl === normalizedUrl;
}

/**
 * 保存データを安全な形に正規化
 * 型崩れや不正値で実行時エラーにならないよう防御する
 */
function normalizeProfileData(raw) {
    const safe = createDefaultProfile();
    if (!raw || typeof raw !== 'object') return safe;

    safe.name = normalizeProfileName(raw.name, _defaultProfile.name);

    safe.avatar = (typeof raw.avatar === 'string' && AVATAR_ICON_MAP[raw.avatar])
        ? raw.avatar
        : _defaultProfile.avatar;

    safe.badges = Array.isArray(raw.badges)
        ? raw.badges.filter(id => typeof id === 'string').slice(0, 200)
        : [];

    safe.loginCount = Number.isFinite(raw.loginCount)
        ? Math.max(0, Math.floor(raw.loginCount))
        : 0;

    safe.recentApps = Array.isArray(raw.recentApps)
        ? raw.recentApps
            .filter(isValidRecentApp)
            .map(item => ({
                id: item.id.trim(),
                name: (typeof item.name === 'string' ? item.name.trim() : '').slice(0, 80),
                url: _appUrlById.get(item.id.trim()) || ''
            }))
            .filter(item => item.id && item.name && item.url)
            .slice(0, RECENT_MAX)
        : [];

    safe.darkMode = Boolean(raw.darkMode);
    safe.textSize = raw.textSize === 'large' ? 'large' : 'normal';
    safe.reduceMotion = Boolean(raw.reduceMotion);
    safe.volumeDb = Number.isFinite(raw.volumeDb) ? Math.max(-40, Math.min(0, raw.volumeDb)) : -20;
    safe.isMuted = Boolean(raw.isMuted);

    safe.playCounts = (raw.playCounts && typeof raw.playCounts === 'object') ? { ...raw.playCounts } : {};
    for (const key in safe.playCounts) {
        if (!Number.isFinite(safe.playCounts[key])) {
            safe.playCounts[key] = 0;
        } else {
            safe.playCounts[key] = Math.max(0, Math.floor(safe.playCounts[key]));
        }
    }
    safe.lastMissionClearedDate = typeof raw.lastMissionClearedDate === 'string' ? raw.lastMissionClearedDate : '';

    return safe;
}

/**
 * userProfileへのアクセスをProxy経由で提供
 * 将来的にバリデーションや変更検知を追加可能
 */
export const userProfile = new Proxy(_userProfile, {
    get(target, prop) {
        return target[prop];
    },
    set(target, prop, value) {
        target[prop] = value;
        if (preferenceKeys.has(prop)) dirtyPreferences.add(prop);
        if (hasProfileLocks() && canonicalWasStored && (preferenceKeys.has(prop) || prop === 'name' || prop === 'avatar')) {
            unjournaledFields.add(prop);
        }
        return true;
    }
});

/** 現行プロフィールだけを確認する。読込不能・破損時に旧キーへ戻さない。 */
function readCurrentProfile() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Invalid current profile');
    }
    return data;
}

/** 別タブからの変更は設定だけ反映し、このタブの未保存の選択は優先する。 */
function mergeExternalPreferences(data) {
    let changed = false;
    for (const key of preferenceKeys) {
        if (dirtyPreferences.has(key)) continue;
        let value = data[key];
        if (key === 'textSize') {
            if (value !== 'normal' && value !== 'large') continue;
        } else if (key === 'volumeDb') {
            if (!Number.isFinite(value)) continue;
            value = Math.max(-40, Math.min(0, value));
        } else if (typeof value !== 'boolean') continue;
        if (_userProfile[key] !== value) {
            _userProfile[key] = value;
            changed = true;
        }
    }
    return changed;
}

export function syncExternalProfilePreferences() {
    if (profileReadUnavailable || temporaryProfile || profileInvalidated || !canonicalWasStored) return false;
    try {
        const data = readCurrentProfile();
        if (!data) {
            profileInvalidated = true;
            return false;
        }
        if (!verifyProfileEpoch(data)) return false;
        return mergeExternalPreferences(data);
    } catch (e) {
        console.error('Failed to sync profile preferences:', e);
        return false;
    }
}

/** 削除されたプロフィールは、古いタブから再作成も再削除もしない。 */
function watchProfileRemoval() {
    if (profileRemovalObserverBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    profileRemovalObserverBound = true;
    window.addEventListener('storage', event => {
        if (event.storageArea !== localStorage || !canonicalWasStored) return;
        if (event.key === null || (event.key === STORAGE_KEY && event.newValue === null)) {
            profileInvalidated = true;
            legacyEpochWitness = null;
            return;
        }
        if (!profileInvalidated && profileEpochStored && event.key === STORAGE_KEY && event.oldValue && event.newValue) {
            try {
                const old = JSON.parse(event.oldValue);
                const next = JSON.parse(event.newValue);
                if (old && next && old[VISIT_EPOCH] === profileEpoch && next[VISIT_EPOCH] === undefined) {
                    legacyEpochWitness = old;
                    saveProfile();
                }
            } catch { /* 読めない変更から世代を復元しない。 */ }
        }
    });
}

/** 設定と別に、最新の記録をこのタブに取り込む。未保存の変更はその場に残す。 */
function adoptRecords(data) {
    const next = normalizeProfileData(data);
    const changed = [];
    for (const key of recordKeys) {
        if (!sameRecord(_userProfile[key], next[key])) {
            _userProfile[key] = next[key];
            changed.push(key);
        }
    }
    lastLocalRecordSnapshot = snapshotLocalRecords();
    return changed;
}

function announceRecordChanges(changed) {
    if (changed.length && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('pikalab-profile-records-synced', { detail: changed }));
    }
}

export function syncExternalProfileRecords() {
    if (profileReadUnavailable || temporaryProfile || profileInvalidated || !canonicalWasStored) return false;
    try {
        const current = readCurrentProfile();
        if (!current) {
            profileInvalidated = true;
            return false;
        }
        // 失敗した書込みの未保存差分を、通知で失わない。
        if (!verifyProfileEpoch(current)) return false;
        if (pendingVisitIntents.length || pendingRecentVisits.length || snapshotLocalRecords() !== lastLocalRecordSnapshot) return false;
        const changed = adoptRecords(mergeLegacyEpochWitness(current));
        announceRecordChanges(changed);
        return changed.length > 0;
    } catch (e) {
        console.error('Failed to sync profile records:', e);
        return false;
    }
}

/** 旧版の直接上書き前に確認できた同一世代の既存記録だけを保護する。 */
function mergeLegacyEpochWitness(current) {
    if (!legacyEpochWitness || current[VISIT_EPOCH] !== undefined || profileInvalidated) return current;
    const prior = normalizeProfileData(legacyEpochWitness);
    const next = normalizeProfileData(current);
    const recovered = { ...current };
    if (current.badges === undefined || Array.isArray(current.badges)) recovered.badges = [...new Set([...next.badges, ...prior.badges])].slice(0, 200);
    if (current.playCounts === undefined || (current.playCounts && typeof current.playCounts === 'object' && !Array.isArray(current.playCounts))) {
        recovered.playCounts = { ...(current.playCounts ?? {}) };
        for (const [id,value] of Object.entries(prior.playCounts)) {
            if (countValue(value) > countValue(recovered.playCounts[id])) {
                // own property assignment avoids a legacy special key affecting the prototype.
                Object.defineProperty(recovered.playCounts,id,{value:countValue(value),enumerable:true,configurable:true,writable:true});
            }
        }
    }
    recovered.loginCount = Math.max(next.loginCount, prior.loginCount);
    const ids = new Set(next.recentApps.map(item => item.id));
    recovered.recentApps = [...next.recentApps, ...prior.recentApps.filter(item => !ids.has(item.id))].slice(0, RECENT_MAX);
    if (/^\d{4}-\d{2}-\d{2}$/.test(prior.lastMissionClearedDate) && prior.lastMissionClearedDate > next.lastMissionClearedDate) recovered.lastMissionClearedDate = prior.lastMissionClearedDate;
    const previousReceipts = legacyEpochWitness[VISIT_APPLIED];
    if (Array.isArray(previousReceipts) && previousReceipts.every(isUuid)
        && (current[VISIT_APPLIED] === undefined || (Array.isArray(current[VISIT_APPLIED]) && current[VISIT_APPLIED].every(isUuid)))) {
        recovered[VISIT_APPLIED] = [...new Set([...(current[VISIT_APPLIED] ?? []),...previousReceipts])];
    }
    return recovered;
}

function countValue(value) {
    return Number.isFinite(value) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(value))) : 0;
}

function addCount(value, delta) {
    return Math.min(Number.MAX_SAFE_INTEGER, countValue(value) + delta);
}

function journalKey(epoch, id) {
    return VISIT_JOURNAL_PREFIX + epoch + ':' + id;
}

function appendProfileIntent(fields) {
    const order = Math.max(Date.now(), lastVisitOrder + 1);
    lastVisitOrder = order;
    const op = { id: crypto.randomUUID(), order, ...fields };
    let durable = false;
    try {
        const current = readCurrentProfile();
        if (!current) { profileInvalidated = true; return; }
        if (!verifyProfileEpoch(current)) {
            if (profileInvalidated) return;
        } else if (profileEpochStored) {
            localStorage.setItem(journalKey(profileEpoch, op.id), JSON.stringify(op));
            durable = true;
        }
    } catch (error) {
        console.error('Failed to journal profile intent:', error);
    }
    pendingVisitIntents.push({ op, durable });
}

/** 許可された実際のLab起動だけを、保存を待たずに個別のローカル記録へ残す。 */
export function rememberLabVisit(appId, appName, url, missionDate) {
    if (!hasProfileLocks() || !canonicalWasStored || profileReadUnavailable || temporaryProfile || profileInvalidated) return;
    if (_appUrlById.get(appId) !== url) return;
    appendProfileIntent({ kind: 'visit', appId, appName: String(appName || appId).trim().slice(0, 80) || appId,
        url, missionDate: /^\d{4}-\d{2}-\d{2}$/.test(missionDate || '') ? missionDate : '' });
}

function validFieldIntent(key, value) {
    if (key === 'name') return typeof value === 'string' && normalizeProfileName(value, '') === value && value.length > 0;
    if (key === 'avatar') return typeof value === 'string' && Object.hasOwn(AVATAR_ICON_MAP, value);
    if (key === 'textSize') return value === 'normal' || value === 'large';
    if (key === 'volumeDb') return Number.isFinite(value) && value >= -40 && value <= 0;
    return preferenceKeys.has(key) && typeof value === 'boolean';
}

/** 設定操作も排他待ち中に画面を閉じても失わないよう、明示的な選択だけ先に保留する。 */
function rememberFieldIntents() {
    if (!canonicalWasStored || !unjournaledFields.size) return;
    const changes = {};
    for (const key of unjournaledFields) {
        if (validFieldIntent(key, _userProfile[key])) changes[key] = _userProfile[key];
    }
    unjournaledFields.clear();
    if (Object.keys(changes).length) appendProfileIntent({ kind: 'fields', changes });
}

function readVisitJournal(epoch) {
    const prefix = VISIT_JOURNAL_PREFIX + epoch + ':';
    const entries = new Map();
    // 他の教材の保存内容には触れず、この世代の保留中の起動だけを確認する。
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        const id = key.slice(prefix.length);
        if (!isUuid(id)) continue;
        const raw = localStorage.getItem(key);
        if (raw === null) continue;
        let op;
        try { op = JSON.parse(raw); } catch { continue; }
        if (!op || op.id !== id || !Number.isSafeInteger(op.order) || op.order < 0) continue;
        if (op.kind === 'fields') {
            if (!op.changes || typeof op.changes !== 'object' || Array.isArray(op.changes)
                || !Object.entries(op.changes).length || !Object.entries(op.changes).every(([key,value]) => validFieldIntent(key,value))) continue;
        } else if (op.kind === 'badge') {
            if (op.badge !== 'eduplay') continue;
        } else if ((op.kind !== undefined && op.kind !== 'visit') || _appUrlById.get(op.appId) !== op.url || typeof op.appName !== 'string'
            || typeof op.missionDate !== 'string' || (op.missionDate && !/^\d{4}-\d{2}-\d{2}$/.test(op.missionDate))) continue;
        entries.set(id, { op, durable: true });
    }
    for (const pending of pendingVisitIntents) {
        // 個別ログがなくなった操作は他タブが保存済み。再加算しない。
        if (!pending.durable) entries.set(pending.op.id, pending);
    }
    return [...entries.values()].sort((a,b) => a.op.order - b.op.order || a.op.id.localeCompare(b.op.id));
}

function applyVisitJournal(payload, epoch) {
    if (payload[VISIT_APPLIED] !== undefined && (!Array.isArray(payload[VISIT_APPLIED])
        || payload[VISIT_APPLIED].some(id => !isUuid(id)))) throw new Error('Invalid saved visit receipts');
    const applied = new Set(payload[VISIT_APPLIED] ?? []);
    const entries = readVisitJournal(epoch);
    const activeKeys = new Set(entries.filter(e => e.durable).map(e => e.op.id));
    const cleanup = [];
    for (const { op, durable } of entries) {
        if (!applied.has(op.id) && op.kind === 'fields') {
            Object.assign(payload, op.changes);
            if (durable) applied.add(op.id);
        } else if (!applied.has(op.id) && op.kind === 'badge') {
            if (payload.badges !== undefined && !Array.isArray(payload.badges)) throw new Error('Invalid saved badges');
            const badges = [...(payload.badges ?? [])];
            if (!badges.includes(op.badge) && badges.length < 200) badges.push(op.badge);
            payload.badges = badges;
            if (durable) applied.add(op.id);
        } else if (!applied.has(op.id)) {
            if (payload.badges !== undefined && !Array.isArray(payload.badges)) throw new Error('Invalid saved badges');
            if (payload.playCounts !== undefined && (!payload.playCounts || typeof payload.playCounts !== 'object' || Array.isArray(payload.playCounts))) {
                throw new Error('Invalid saved play counts');
            }
            const badges = [...(payload.badges ?? [])];
            if (!badges.includes(op.appId) && badges.length < 200) badges.push(op.appId);
            payload.badges = badges;
            payload.playCounts = { ...(payload.playCounts ?? {}), [op.appId]: addCount(payload.playCounts?.[op.appId], 1) };
            const recent = normalizeProfileData(payload).recentApps;
            payload.recentApps = [{ id: op.appId, name: op.appName.trim().slice(0, 80) || op.appId, url: op.url },
                ...recent.filter(item => item.id !== op.appId)].slice(0, RECENT_MAX);
            if (op.missionDate) {
                const date = payload.lastMissionClearedDate;
                if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || op.missionDate >= date) payload.lastMissionClearedDate = op.missionDate;
            }
            if (durable) applied.add(op.id);
        }
        if (durable) cleanup.push(journalKey(epoch, op.id));
    }
    // 先にプロフィールと処理済IDを1回で保存し、その後だけログを削除。中断・削除拒否で二重加算しない。
    const keep = [...applied].filter(id => activeKeys.has(id) || localStorage.getItem(journalKey(epoch, id)) !== null);
    if (keep.length) payload[VISIT_APPLIED] = keep;
    else delete payload[VISIT_APPLIED];
    return cleanup;
}

/** 旧画面の記録全体ではなく、そのタブで起きた変更のみを最新保存値に適用する。 */
function mergeRecordsForSave(current, before, useVisitIntents = false, useFieldIntents = false) {
    const payload = { ...current };
    const latest = normalizeProfileData(current);
    for (const key of ['name', 'avatar']) {
        if (!useFieldIntents && !sameRecord(_userProfile[key], before[key])) payload[key] = _userProfile[key];
    }

    const loginDelta = countValue(_userProfile.loginCount) - countValue(before.loginCount);
    if (loginDelta > 0) payload.loginCount = addCount(latest.loginCount, loginDelta);

    // スタンプは追加操作だけ。旧タブに残っている既存スタンプの無条件な合併はしない。
    const added = _userProfile.badges.filter(id => !before.badges.includes(id) && (!useVisitIntents || !_launchableAppIds.has(id)));
    if (added.length) {
        if (current.badges !== undefined && !Array.isArray(current.badges)) throw new Error('Invalid saved badges');
        const badges = [...(current.badges ?? [])];
        for (const id of added) {
            if (!badges.includes(id) && badges.length < 200) badges.push(id);
        }
        payload.badges = badges;
    }

    // 起動回数は「前回成功時から何回起動したか」だけ加える。他のLabの値はそのまま。
    let updatedCounts = null;
    for (const [id, value] of Object.entries(_userProfile.playCounts)) {
        if (useVisitIntents || !_launchableAppIds.has(id)) continue;
        const delta = countValue(value) - countValue(before.playCounts[id]);
        if (delta <= 0) continue;
        if (!updatedCounts) {
            if (current.playCounts !== undefined && (!current.playCounts || typeof current.playCounts !== 'object' || Array.isArray(current.playCounts))) {
                throw new Error('Invalid saved play counts');
            }
            updatedCounts = { ...(current.playCounts ?? {}) };
        }
        updatedCounts[id] = addCount(latest.playCounts[id], delta);
    }
    if (updatedCounts) payload.playCounts = updatedCounts;

    // 履歴は実際に開いたLabだけ先頭へ。以前の履歴全体をコピーすると相手の履歴を消してしまう。
    if (!useVisitIntents && pendingRecentVisits.length) {
        const ids = new Set(pendingRecentVisits.map(item => item.id));
        payload.recentApps = [...pendingRecentVisits, ...latest.recentApps.filter(item => !ids.has(item.id))].slice(0, RECENT_MAX);
    }

    const date = _userProfile.lastMissionClearedDate;
    if (!useVisitIntents && date !== before.lastMissionClearedDate && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
        // 遅れて保存した前日分で、別タブの新しいチェックイン日を戻さない。
        const currentDate = latest.lastMissionClearedDate;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(currentDate) || date >= currentDate) payload.lastMissionClearedDate = date;
    }
    for (const key of preferenceKeys) {
        if (!useFieldIntents || !validFieldIntent(key, payload[key])) payload[key] = _userProfile[key];
    }
    return payload;
}

function persistProfile(refreshPreferences, initialData = null, normalizeOnInit = false) {
    try {
        let payload = initialData && typeof initialData === 'object' && !Array.isArray(initialData)
            ? { ...initialData, ..._userProfile } : _userProfile;
        let cleanup = [];
        if (refreshPreferences) {
            let current = readCurrentProfile();
            if (profileInvalidated) return false;
            // 別タブで削除された保存内容を、古いスナップショットから復活させない。
            if (canonicalWasStored && !current) {
                profileInvalidated = true;
                return false;
            }
            // 初回ログイン中に別タブが保存したプロフィールを上書きしない。
            if (!canonicalWasStored && current) return false;
            if (current && !verifyProfileEpoch(current)) return false;
            if (current) current = mergeLegacyEpochWitness(current);
            if (current && normalizeOnInit) current = { ...current, ...normalizeProfileData(current) };
            if (current && mergeExternalPreferences(current)) {
                if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
                    window.dispatchEvent(new Event('pikalab-profile-preferences-synced'));
                }
            }
            if (current && lastLocalRecordSnapshot !== null) {
                payload = mergeRecordsForSave(current, JSON.parse(lastLocalRecordSnapshot), hasProfileLocks() && pendingVisitIntents.some(entry => entry.op.kind !== 'fields'), hasProfileLocks());
            }
        }
        if (hasProfileLocks()) {
            // 初回の世代作成も排他区間だけで行う。未保存の初回入室には既存のローカル状態を使う。
            if (!profileEpoch) profileEpoch = crypto.randomUUID();
            payload = { ...payload, [VISIT_EPOCH]: profileEpoch };
            if (canonicalWasStored) cleanup = applyVisitJournal(payload, profileEpoch);
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        canonicalWasStored = true;
        if (hasProfileLocks()) profileEpochStored = true;
        legacyEpochWitness = null;
        pendingVisitIntents = [];
        for (const key of cleanup) {
            try { localStorage.removeItem(key); } catch (error) { console.error('Failed to clear journal receipt:', error); }
        }
        dirtyPreferences.clear();
        unjournaledFields.clear();
        pendingRecentVisits = [];
        if (hasProfileLocks() && mergeExternalPreferences(payload) && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new Event('pikalab-profile-preferences-synced'));
        }
        watchProfileRemoval();
        // 書き込めた値だけを基点にする。書込み拒否時は未保存差分を再試行できる。
        const changed = adoptRecords(payload);
        announceRecordChanges(changed);
        return true;
    } catch (e) {
        console.error('Failed to save profile:', e);
        return false;
    }
}

/** 一時利用・読込不能状態は保存せず、連続更新は一度だけ保存する。 */
export function saveProfile() {
    if (profileReadUnavailable || temporaryProfile || profileInvalidated) return false;
    if (profileUpdateDepth > 0) {
        profileSavePending = true;
        return false;
    }
    if (hasProfileLocks()) {
        rememberFieldIntents();
        if (!saveQueued) {
            saveQueued = true;
            queueProfileWork(() => {
                saveQueued = false;
                if (profileReadUnavailable || temporaryProfile || profileInvalidated) return false;
                return persistProfile(true);
            });
        }
        // 非同期で排他待ち。保存完了とは返さない。
        return false;
    }
    return persistProfile(true);
}

/**
 * 一回の操作による同期更新をまとめ、保存とJSON化を最後の一回だけ行う。
 * 通常のsaveProfileや入れ子の更新も同じ保存経路を使う。
 */
export function batchProfileUpdates(update) {
    profileUpdateDepth++;
    try {
        return update();
    } finally {
        profileUpdateDepth--;
        if (profileUpdateDepth === 0 && profileSavePending) {
            profileSavePending = false;
            saveProfile();
        }
    }
}

/**
 * プロフィールを読み込み
 * @returns {boolean} 読み込み成功したかどうか
 */
export function loadProfile() {
    if (temporaryProfile || profileInvalidated) return false;
    let savedData;
    let fromLegacy = false;
    try {
        savedData = localStorage.getItem(STORAGE_KEY);
        if (!savedData) {
            savedData = localStorage.getItem(STORAGE_KEY_LEGACY);
            fromLegacy = Boolean(savedData);
        }
    } catch (e) {
        // 保存領域の読み取り拒否はデータ破損ではない。既存データを削除・上書きしない。
        profileReadUnavailable = true;
        console.error('Saved profile error:', e);
        return false;
    }
    profileReadUnavailable = false;
    if (!savedData) return false;

    let parsed;
    try {
        parsed = JSON.parse(savedData);
    } catch (e) {
        console.error('Saved profile error:', e);
        // 旧データは移行成功まで残し、不正な現行JSONだけを除去する。
        if (!fromLegacy) {
            try { localStorage.removeItem(STORAGE_KEY); }
            catch (removeError) { console.error('Failed to remove broken profile:', removeError); }
        }
        return false;
    }
    Object.assign(_userProfile, normalizeProfileData(parsed));
    dirtyPreferences.clear();
    pendingRecentVisits = [];
    pendingVisitIntents = [];
    unjournaledFields.clear();
    lastLocalRecordSnapshot = snapshotLocalRecords();
    canonicalWasStored = !fromLegacy;
    if (canonicalWasStored) watchProfileRemoval();
    if (hasProfileLocks()) {
        if (!fromLegacy && !verifyProfileEpoch(parsed)) return true;
        queueProfileWork(() => {
            if (temporaryProfile || profileInvalidated) return false;
            if (!fromLegacy) return persistProfile(true, null, true);
            // 先に別タブが移行していればその現行記録だけを採用する。
            const current = readCurrentProfile();
            if (current) {
                canonicalWasStored = true;
                if (!verifyProfileEpoch(current)) return false;
                return persistProfile(true, null, true);
            }
            if (localStorage.getItem(STORAGE_KEY_LEGACY) !== savedData) return false;
            const persisted = persistProfile(false, parsed);
            if (persisted) {
                try { localStorage.removeItem(STORAGE_KEY_LEGACY); } catch (error) { console.error('Failed to remove legacy profile:', error); }
            }
            return persisted;
        });
        return true;
    }
    const persisted = persistProfile(false, parsed);
    if (fromLegacy && persisted) {
        try {
            localStorage.removeItem(STORAGE_KEY_LEGACY);
            console.log('[PikaLab] プロフィールデータを新しいキーに移行しました。');
        } catch (e) {
            // 旧キー削除の拒否で、読み込み済みの記録や新キーを失わない。
            console.error('Failed to remove legacy profile:', e);
        }
    }
    return true;
}

/**
 * ユーザーデータをリセット
 */
export function resetUserData() {
    if (confirm('ほんとうに データを けしますか？ (ログアウト)')) {
        // 一時利用中のログアウトで、読み込めなかった既存の記録を削除しない。
        if (profileReadUnavailable || temporaryProfile || profileInvalidated) {
            location.reload();
            return;
        }
        if (hasProfileLocks()) {
            profileInvalidated = true;
            queueProfileWork(() => {
                try {
                    const current = readCurrentProfile();
                    // 古い世代のログアウトで、新しいプロフィールを削除しない。
                    if (current && (!profileEpochStored || current[VISIT_EPOCH] === profileEpoch)) {
                        localStorage.removeItem(STORAGE_KEY);
                        if (profileEpochStored) {
                            const prefix = VISIT_JOURNAL_PREFIX + profileEpoch + ':';
                            const keys = [];
                            for (let i = 0; i < localStorage.length; i++) {
                                const key = localStorage.key(i);
                                if (key?.startsWith(prefix)) keys.push(key);
                            }
                            for (const key of keys) localStorage.removeItem(key);
                        }
                    }
                } catch (error) { console.error('Failed to clear profile:', error); }
                location.reload();
                return true;
            });
            return;
        }
        try {
            localStorage.removeItem(STORAGE_KEY);
            profileInvalidated = true;
        } catch (e) {
            console.error('Failed to clear profile:', e);
        }
        location.reload();
    }
}

/**
 * スタンプを追加
 * Lab IDは初回訪問の記録。学習完了や習熟度は表さない。
 */
export function addBadge(badgeId, playBadgeSound = null) {
    if (!userProfile.badges.includes(badgeId)) {
        userProfile.badges.push(badgeId);
        saveProfile();
        updateProfileUI();
        if (playBadgeSound) {
            setTimeout(() => playBadgeSound('badge'), TIMING.TRANSITION);
        }
    }
}

/**
 * 最近のアプリを記録
 */
export function recordRecentApp(appId, appName, url) {
    const normalizedId = typeof appId === 'string' ? appId.trim() : '';
    const expectedUrl = _appUrlById.get(normalizedId);
    if (!normalizedId || !expectedUrl || url === '#') return;

    const safeName = (typeof appName === 'string' ? appName.trim() : '').slice(0, 80) || normalizedId;
    const list = Array.isArray(userProfile.recentApps) ? userProfile.recentApps : [];
    const filtered = list.filter(item => item && item.id !== normalizedId && isValidRecentApp(item));
    const visited = { id: normalizedId, name: safeName, url: expectedUrl };
    filtered.unshift(visited);
    userProfile.recentApps = filtered.slice(0, RECENT_MAX);
    if (!temporaryProfile && !profileReadUnavailable && !profileInvalidated) {
        pendingRecentVisits = [visited, ...pendingRecentVisits.filter(item => item.id !== normalizedId)].slice(0, RECENT_MAX);
    }
    saveProfile();
}

/**
 * アバター絵文字を取得
 */
export function getAvatarEmoji(type) {
    return AVATAR_EMOJI_MAP[type] || AVATAR_EMOJI_MAP.face;
}

/**
 * プロフィールUIを更新
 */
export function updateProfileUI() {
    const headerUsername = document.getElementById('header-username');
    const headerAvatar = document.getElementById('header-avatar');
    const modalAvatarDisplay = document.getElementById('modal-avatar-display');
    const modalUsernameDisplay = document.getElementById('modal-username-display');
    const userRankDisplay = document.getElementById('user-rank-display');
    const rankTitle = document.getElementById('rank-title');
    const rankDesc = document.getElementById('rank-desc');
    const rankProgress = document.getElementById('rank-progress');

    if (headerUsername) headerUsername.textContent = userProfile.name;
    if (headerAvatar) {
        const icon = AVATAR_ICON_MAP[userProfile.avatar] || AVATAR_ICON_MAP.face;
        headerAvatar.textContent = icon;
    }
    if (modalAvatarDisplay) modalAvatarDisplay.textContent = getAvatarEmoji(userProfile.avatar);
    if (modalUsernameDisplay) modalUsernameDisplay.textContent = userProfile.name;

    // ランクは「訪問したLab数」のみで計算する。first-login等のシステムスタンプは含めない。
    const visitedLabCount = countVisitedLabs(userProfile.badges, _launchableAppIds);
    const rankInfo = RANK_THRESHOLDS.find(r => visitedLabCount >= r.min) || RANK_THRESHOLDS[RANK_THRESHOLDS.length - 1];

    if (userRankDisplay) userRankDisplay.textContent = rankInfo.rank;
    if (rankTitle) rankTitle.textContent = rankInfo.rank;
    if (rankDesc) rankDesc.textContent = rankInfo.desc;
    if (rankProgress) rankProgress.style.width = `${rankInfo.progress}%`;

    const rankLabel = rankTitle?.parentElement?.previousElementSibling;
    if (rankLabel) rankLabel.textContent = 'ラボ探索ランク';

    // 記録UIも、起動履歴を学習到達度のように誤認させない表現へ揃える。
    const recordSubtitle = document.getElementById('record-modal-title')?.nextElementSibling;
    if (recordSubtitle) recordSubtitle.textContent = 'あつめたスタンプとラボ利用の記録だよ！';

    const stampHeading = document.getElementById('badge-grid')?.parentElement?.querySelector('h3');
    if (stampHeading) stampHeading.textContent = '訪問・記念スタンプ';

    const dashboardHeading = document.getElementById('radar-chart-container')?.parentElement?.querySelector('h4');
    if (dashboardHeading) dashboardHeading.textContent = 'ラボ利用ダッシュボード';
}

/**
 * 名前を編集
 */
export function editUserName(playSound = null) {
    if (playSound) playSound('click');
    const currentName = userProfile.name || 'ゲスト';
    const newName = prompt('新しいおなまえを入力してね！', currentName);

    const normalizedName = normalizeProfileName(newName, '');
    if (normalizedName) {
        userProfile.name = normalizedName;
        saveProfile();
        updateProfileUI();
        if (playSound) playSound('success');
    }
}

const BADGE_ENTRIES = Object.entries(BADGE_DEFINITIONS);
const BADGE_LOCKED_CLASS = 'badge-item aspect-square rounded-xl flex flex-col items-center justify-center p-2 transition-all bg-slate-100 border-2 border-slate-200 text-slate-300 grayscale';
const BADGE_UNLOCKED_BASE_CLASS = 'badge-item aspect-square rounded-xl flex flex-col items-center justify-center p-2 transition-all bg-white shadow-sm border-transparent';

let renderedBadgeGrid = null;
const badgeDomCache = new Map();

/**
 * ラボ訪問スタンプのグリッドをレンダリング（DOMトラッシング対策済み）
 */
export function renderBadges() {
    const grid = document.getElementById('badge-grid');
    if (!grid) return;

    // 初回（またはDOM差し替え時）のみDOM要素を構築
    if (renderedBadgeGrid !== grid || badgeDomCache.size === 0) {
        grid.innerHTML = '';
        badgeDomCache.clear();
        const useFragment = typeof document.createDocumentFragment === 'function';
        const target = useFragment ? document.createDocumentFragment() : grid;

        for (let i = 0; i < BADGE_ENTRIES.length; i++) {
            const [id, def] = BADGE_ENTRIES[i];
            const el = document.createElement('div');
            el.id = `badge-item-${id}`;
            el.className = 'badge-item aspect-square rounded-xl flex flex-col items-center justify-center p-2 border-2 transition-all';
            
            el.innerHTML = `
                <span class="material-symbols-rounded text-3xl mb-1">${def.icon}</span>
                <span class="badge-label text-[10px] font-bold leading-tight text-center">???</span>
            `;
            target.appendChild(el);
            badgeDomCache.set(id, {
                el,
                label: el.querySelector('.badge-label'),
                def
            });
        }
        if (useFragment) {
            grid.appendChild(target);
        }
        renderedBadgeGrid = grid;
    }

    // 2回目以降は状態（CSSクラスとテキスト）のみを更新
    const ownedBadges = new Set(userProfile.badges);
    for (let i = 0; i < BADGE_ENTRIES.length; i++) {
        const [id, def] = BADGE_ENTRIES[i];
        const cached = badgeDomCache.get(id);
        const el = cached && cached.el.isConnected !== false ? cached.el : document.getElementById(`badge-item-${id}`);
        if (!el) continue;

        const label = cached && cached.el === el ? cached.label : el.querySelector('.badge-label');
        if (ownedBadges.has(id)) {
            el.className = `${BADGE_UNLOCKED_BASE_CLASS} ${def.color}`;
            if (label) label.textContent = def.name;
        } else {
            el.className = BADGE_LOCKED_CLASS;
            if (label) label.textContent = '???';
        }
    }
}