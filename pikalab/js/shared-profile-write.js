/* Shared child-page writer. Uses the same lock and field journal as the portal.
 * No DOM, network, profile initialization, or background writes. */
(function (scope) {
    'use strict';
    const CURRENT = 'pikalab_profile_v1', LEGACY = 'wonder_school_profile_v2';
    const LOCK = 'pikalab-profile-v1', EPOCH = 'visitEpochV1', APPLIED = 'visitAppliedV1';
    const PREFIX = 'pikalab_visit_pending_v1:';
    const isUuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
    const preferenceKeys = new Set(['darkMode', 'textSize', 'reduceMotion', 'volumeDb', 'isMuted']);
    // Match TOP's validFieldIntent; contract test compares actual TOP function.
    const validField = (key, value) => {
        if (key === 'name') return typeof value === 'string' && value.length > 0 && value.trim().slice(0, 40) === value;
        if (key === 'avatar') return ['face', 'sentiment_satisfied', 'psychology', 'robot_2'].includes(value);
        if (key === 'textSize') return value === 'normal' || value === 'large';
        if (key === 'volumeDb') return Number.isFinite(value) && value >= -40 && value <= 0;
        return preferenceKeys.has(key) && typeof value === 'boolean';
    };
    const result = (saved = false, awarded = false, profile = null) => ({ saved, awarded, profile });
    const supports = storage => {
        try {
            return typeof scope.navigator?.locks?.request === 'function' &&
                typeof scope.crypto?.randomUUID === 'function' && typeof storage?.key === 'function';
        } catch { return false; }
    };
    function read(storage) {
        let key = CURRENT, raw = storage.getItem(key);
        if (raw === null) { key = LEGACY; raw = storage.getItem(key); }
        const profile = raw === null ? {} : JSON.parse(raw);
        if (!isObject(profile)) throw new Error('Invalid shared profile');
        return { key, raw, profile };
    }
    let lastOrder = 0;
    let adopted = null;
    function readChildJournal(storage, epoch, profile, own) {
        const prefix = PREFIX + epoch + ':';
        if (profile[APPLIED] !== undefined && (!Array.isArray(profile[APPLIED]) || !profile[APPLIED].every(isUuid))) {
            throw new Error('Invalid profile receipts');
        }
        const applied = new Set(profile[APPLIED] || []);
        const entries = new Map();
        // Consume settings and badge intents only. Leave visits and unknown operations to TOP.
        function collect(key) {
            if (!key?.startsWith(prefix)) return;
            const id = key.slice(prefix.length);
            if (!isUuid(id)) return;
            const raw = storage.getItem(key);
            if (raw === null) return;
            let op;
            try { op = JSON.parse(raw); } catch { return; }
            if (!op || op.id !== id || !Number.isSafeInteger(op.order) || op.order < 0) return;
            if (op.kind === 'fields') {
                if (!isObject(op.changes) || !Object.keys(op.changes).length ||
                    !Object.entries(op.changes).every(([k,v]) => validField(k,v))) return;
            } else if (op.kind !== 'badge' || op.badge !== 'eduplay') return;
            entries.set(id, { key, op });
        }
        for (let i = 0; i < storage.length; i++) collect(storage.key(i));
        // Other tabs can append journal keys before acquiring the lock. If the
        // enumeration shifts, still examine our own durable intent explicitly.
        if (own) collect(own);
        const cleanup = [], awarded = new Set();
        for (const { key, op } of [...entries.values()].sort((a,b) => a.op.order - b.op.order || a.op.id.localeCompare(b.op.id))) {
            if (!applied.has(op.id)) {
                if (op.kind === 'fields') Object.assign(profile, op.changes);
                else if (addBadge(profile, op.badge)) awarded.add(key);
                applied.add(op.id);
            }
            cleanup.push(key);
        }
        // Keep visit receipts intact, including receipts whose cleanup was denied.
        const keep = [...applied].filter(id => storage.getItem(prefix + id) !== null);
        if (keep.length) profile[APPLIED] = keep;
        else delete profile[APPLIED];
        return { cleanup, awarded };
    }
    function addBadge(profile, badge) {
        if (profile.badges === undefined) profile.badges = [];
        if (!Array.isArray(profile.badges)) throw new Error('Invalid saved badges');
        if (profile.badges.includes(badge) || profile.badges.length >= 200) return false;
        profile.badges.push(badge);
        return true;
    }
    function write(storage, { fields = {}, badge = false, createLegacy = true, defaults = {} } = {}) {
        // Callers keep the existing synchronous path only if Web Locks are unsupported.
        if (!supports(storage)) return Promise.resolve(result());
        if (!isObject(fields) || !Object.entries(fields).every(([k,v]) => preferenceKeys.has(k) && validField(k,v)) ||
            !isObject(defaults) || !Object.entries(defaults).every(([k,v]) => preferenceKeys.has(k) && validField(k,v)) ||
            (badge !== false && (badge !== 'eduplay' || Object.keys(fields).length))) return Promise.resolve(result());
        fields = { ...fields }; defaults = { ...defaults };
        try {
            const initial = read(storage);
            if (!createLegacy && initial.raw === null) return Promise.resolve(result());
            if (badge && Array.isArray(initial.profile.badges) && initial.profile.badges.includes(badge)) return Promise.resolve(result(true, false, initial.profile));
            const epoch = initial.key === CURRENT ? initial.profile[EPOCH] : undefined;
            if (epoch !== undefined && !isUuid(epoch)) return Promise.resolve(result());
            let own = null;
            // Same protocol as TOP: journal an explicit field choice before waiting.
            if (isUuid(epoch) && (Object.keys(fields).length || badge)) {
                const id = scope.crypto.randomUUID();
                lastOrder = Math.max(Date.now(), lastOrder + 1);
                own = PREFIX + epoch + ':' + id;
                storage.setItem(own, JSON.stringify({ id, order: lastOrder, ...(badge ? { kind: 'badge', badge } : { kind: 'fields', changes: fields }) }));
            }
            return Promise.resolve(scope.navigator.locks.request(LOCK, { mode: 'exclusive' }, () => {
                try {
                    const live = read(storage);
                    if (live.key !== initial.key) {
                        if (own) try { storage.removeItem(own); } catch {}
                        return result();
                    }
                    let liveEpoch = live.key === CURRENT ? live.profile[EPOCH] : undefined;
                    if (isUuid(epoch)) {
                        if (liveEpoch !== epoch) {
                            if (own) try { storage.removeItem(own); } catch {}
                            return result();
                        }
                    } else {
                        // No generation witness: do not apply a queued action to a different profile.
                        // A previous write in this same document may establish the witness.
                        const same = live.raw === initial.raw ||
                            (adopted && adopted.storage === storage && adopted.key === live.key && adopted.initialRaw === initial.raw &&
                             (isUuid(adopted.epoch) ? liveEpoch === adopted.epoch : live.raw === adopted.lastRaw));
                        if (!same || (liveEpoch !== undefined && !isUuid(liveEpoch))) return result();
                        if (live.key === CURRENT && liveEpoch === undefined) {
                            liveEpoch = scope.crypto.randomUUID();
                            live.profile[EPOCH] = liveEpoch;
                        }
                    }
                    if (!createLegacy && live.raw === null) return result();
                    const profile = live.profile;
                    for (const [k,v] of Object.entries(defaults)) if (!validField(k, profile[k])) profile[k] = v;
                    // Existing TOP may already have applied our journal. Never replay own fields.
                    // For a profile which had no generation when clicked, only this captured intent is applied.
                    let cleanup = [], awarded = false;
                    if (isUuid(liveEpoch)) {
                        const journal = readChildJournal(storage, liveEpoch, profile, own);
                        cleanup = journal.cleanup;
                        // The first lock holder may apply another tab's simultaneous badge intent.
                        // Announce the actual new badge once, not twice or never on UUID ties.
                        awarded = Boolean(badge && journal.awarded.size);
                    }
                    if (!own) {
                        Object.assign(profile, fields);
                        if (badge) awarded = addBadge(profile, badge);
                    }
                    const value = JSON.stringify(profile);
                    if (value !== live.raw) storage.setItem(live.key, value);
                    // Keep receipts until the corresponding journal is actually gone.
                    for (const key of cleanup) {
                        try { storage.removeItem(key); } catch { /* receipt remains for retry */ }
                    }
                    if (!isUuid(epoch)) adopted = { storage, key: live.key, initialRaw: initial.raw, epoch: liveEpoch, lastRaw: value };
                    return result(true, awarded, profile);
                } catch (error) {
                    scope.console?.warn('PikaLab shared profile save failed', error);
                    return result();
                }
            })).catch(error => {
                scope.console?.warn('PikaLab shared profile lock failed', error);
                return result();
            });
        } catch (error) {
            scope.console?.warn('PikaLab shared profile write unavailable', error);
            return Promise.resolve(result());
        }
    }
    const api = Object.freeze({ supports, write, validField });
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else scope.PikaProfileWriter = api;
})(typeof window !== 'undefined' ? window : globalThis);
