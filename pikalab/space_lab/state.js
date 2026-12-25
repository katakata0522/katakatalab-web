// ============================================================
// ほしぞら・アドベンチャー - state.js
// アプリケーション全体の状態管理モジュール
// ============================================================
import { CONFIG } from './config.js';
import { normalizeSpaceLabState } from './state-normalizer.mjs';

function parseStoredJson(rawValue, fallbackValue) {
    if (!rawValue) return fallbackValue;
    try {
        return JSON.parse(rawValue);
    } catch (error) {
        console.warn('[State] 保存データを読み込めないため、安全な既定値を使用します。', error);
        return fallbackValue;
    }
}

// ============================================================
// 例外安全な localStorage ヘルパー
// ============================================================
export const StorageHelper = {
    _fallbackMemory: Object.create(null),
    _isAvailable: null,

    checkAvailability() {
        if (this._isAvailable !== null) return this._isAvailable;
        try {
            const key = '__storage_test__';
            localStorage.setItem(key, key);
            localStorage.removeItem(key);
            this._isAvailable = true;
        } catch (e) {
            this._isAvailable = false;
            console.warn('[StorageHelper] localStorage is not available. Falling back to memory storage.');
        }
        return this._isAvailable;
    },

    getItem(key, defaultValue = null, requireReadableStorage = false) {
        // 保存先が途中で容量不足になった場合も、このセッションの最新値を優先する。
        if (Object.prototype.hasOwnProperty.call(this._fallbackMemory, key)) return this._fallbackMemory[key];
        try {
            // 書き込み容量がなくても既存の進捗は読めるため、書き込み検査で制限しない。
            const val = localStorage.getItem(key);
            return val !== null ? val : defaultValue;
        } catch (e) {
            if (requireReadableStorage) throw e;
            console.warn('[StorageHelper] getItem failed:', e);
            return defaultValue;
        }
    },

    setItem(key, value) {
        const valStr = String(value);
        try {
            // 容量やアクセスが回復した場合は、次の保存から通常の永続化へ戻す。
            localStorage.setItem(key, valStr);
            delete this._fallbackMemory[key];
            this._isAvailable = true;
            return true;
        } catch (e) {
            this._isAvailable = false;
            console.warn('[StorageHelper] setItem failed:', e);
            this._fallbackMemory[key] = valStr;
            return false;
        }
    }

};

export const State = {
    visited:        new Set(),
    scrollX:        0,
    scrollVelocity: 0,
    isDragging:     false,
    dragStartX:     0,
    dragLastX:      0,
    audioInit:      false,
    bgmStarted:     false,
    solvedQuizzes:  {},   // planetId -> Array of solved quiz indexes (0, 1, 2)
    readSecrets:    [],   // read secret column IDs
    isMuted:        false,
    currentPlanet:  null,
    ufoInterval:    null,
    hoveredPlanet:  null,
    images:         {},   // id -> HTMLImageElement
    bgImage:        null,
    planetData:     [],   // computed canvas positions
    totalWidth:     0,
    viewportW:      0,
    viewportH:      0,
    dpr:            1,

    _unreadProgress: new Set(),

    _loadProgress(key, fallback) {
        try {
            return parseStoredJson(StorageHelper.getItem(key, null, true), fallback);
        } catch (error) {
            this._unreadProgress.add(key);
            console.warn('[StorageHelper] getItem failed:', error);
            return fallback;
        }
    },

    init() {
        try {
            const normalized = normalizeSpaceLabState({
                visited: this._loadProgress(CONFIG.STORAGE_KEY_VISITED, []),
                solvedQuizzes: this._loadProgress(CONFIG.STORAGE_KEY_SOLVED_QUIZZES, {}),
                readSecrets: this._loadProgress(CONFIG.STORAGE_KEY_READ_SECRETS, [])
            });
            this.visited = new Set(normalized.visited);
            this.solvedQuizzes = normalized.solvedQuizzes;
            this.readSecrets = normalized.readSecrets;
            
            // wonder_school_profile_v2 (ポータル設定) からミュートを同期
            let isMutedSet = false;
            try {
                const portalRaw = StorageHelper.getItem('wonder_school_profile_v2');
                if (portalRaw) {
                    const portalData = JSON.parse(portalRaw);
                    if (typeof portalData?.isMuted === 'boolean') {
                        this.isMuted = portalData.isMuted;
                        isMutedSet = true;
                    }
                }
            } catch (e) {
                console.warn('Failed to sync portal mute in space_lab:', e);
            }

            if (!isMutedSet) {
                const savedMuted = StorageHelper.getItem(CONFIG.STORAGE_KEY_BGM_MUTED);
                if (savedMuted) {
                    this.isMuted = savedMuted === 'true';
                }
            }

        } catch(e) {
            console.warn('Failed to load State:', e);
        }
    },
    
    saveMute() {
        StorageHelper.setItem(CONFIG.STORAGE_KEY_BGM_MUTED, String(this.isMuted));
        const key = 'wonder_school_profile_v2';
        const profile = parseStoredJson(StorageHelper.getItem(key), null);
        // ポータルの既存設定だけを更新し、破損データや未作成のプロフィールは置き換えない。
        if (profile && typeof profile === 'object' && !Array.isArray(profile)) {
            StorageHelper.setItem(key, JSON.stringify({ ...profile, isMuted: this.isMuted }));
        }
    },

    _saveProgress(key, snapshot, recover, applyRecovered) {
        const wasUnread = this._unreadProgress.has(key);
        let data = snapshot();
        if (wasUnread) {
            let raw;
            try {
                // 起動時に読めなかった保存先を、セッション内の控えではなく実データから再読取する。
                raw = localStorage.getItem(key);
            } catch (error) {
                console.warn('[StorageHelper] getItem failed:', error);
                return false;
            }
            data = recover(parseStoredJson(raw, null), data);
        }
        const saved = StorageHelper.setItem(key, JSON.stringify(data));
        if (saved && wasUnread) {
            // 永続化できた時点でのみ、読み戻した過去の進捗を画面内の状態に合流する。
            // 書込失敗中に他の操作で旧保存値が消えた場合への再保存は、次回の実読取に従う。
            applyRecovered(data);
            this._unreadProgress.delete(key);
        }
        return saved;
    },

    save() {
        try {
            this._saveProgress(CONFIG.STORAGE_KEY_VISITED, () => [...this.visited], (stored, current) => {
                const previous = normalizeSpaceLabState({ visited: stored }).visited;
                return [...new Set([...previous, ...current])];
            }, data => { this.visited = new Set(data); });
            this._saveProgress(CONFIG.STORAGE_KEY_SOLVED_QUIZZES, () => this.solvedQuizzes, (stored, current) => {
                const previous = normalizeSpaceLabState({ solvedQuizzes: stored }).solvedQuizzes;
                const merged = { ...current };
                for (const [planetId, indexes] of Object.entries(previous)) {
                    merged[planetId] = [...new Set([...indexes, ...(current[planetId] || [])])].sort((a, b) => a - b);
                }
                return merged;
            }, data => { this.solvedQuizzes = data; });
            StorageHelper.setItem(CONFIG.STORAGE_KEY_BGM_MUTED, String(this.isMuted));
            this._saveProgress(CONFIG.STORAGE_KEY_READ_SECRETS, () => this.readSecrets, (stored, current) => {
                const previous = normalizeSpaceLabState({ readSecrets: stored }).readSecrets;
                return [...new Set([...previous, ...current])];
            }, data => { this.readSecrets = data; });
        } catch(e) {
            console.warn('Failed to save State:', e);
        }
    }
};

