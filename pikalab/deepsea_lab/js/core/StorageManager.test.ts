import { describe, it, expect, beforeEach, vi } from 'vitest';
import { StorageManager } from './StorageManager';

describe('StorageManager', () => {
    let storageManager: StorageManager;
    let mockStorage: Record<string, string>;

    beforeEach(() => {
        mockStorage = {};

        // localStorage のモック
        const localStorageMock = {
            getItem: vi.fn((key: string) => mockStorage[key] || null),
            setItem: vi.fn((key: string, value: string) => {
                mockStorage[key] = value;
            }),
            removeItem: vi.fn((key: string) => {
                delete mockStorage[key];
            }),
            clear: vi.fn(() => {
                mockStorage = {};
            })
        };

        vi.stubGlobal('localStorage', localStorageMock);
        
        storageManager = new StorageManager();
    });

    it('should return empty array if no data exists', () => {
        expect(storageManager.load()).toEqual([]);
    });

    it('should correctly save and load data with versioning', () => {
        const testData = ['shark', 'whale'];
        const saveResult = storageManager.save(testData);
        
        expect(saveResult).toBe(true);
        expect(storageManager.load()).toEqual(testData);

        // Saved payload should have the version structure
        const raw = JSON.parse(mockStorage['deepsea_captured_ids']);
        expect(raw.v).toBe(1);
        expect(raw.data).toEqual(testData);
    });

    it('should clear data', () => {
        storageManager.save(['squid']);
        expect(storageManager.load()).toEqual(['squid']);
        
        const clearResult = storageManager.clear();
        expect(clearResult).toBe(true);
        expect(storageManager.load()).toEqual([]);
    });
});

describe('保存済みIDの形の検証', () => {
    it.each([null, {}, 'shark', 42])('配列以外のdata=%jを空配列として扱う', (data) => {
        vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ v: 1, data }) });
        expect(new StorageManager().load()).toEqual([]);
        vi.unstubAllGlobals();
    });

    it('現在形式・旧形式・クイズから文字列でないIDを除く', () => {
        const ids = ['shark', null, 2, {}, '', 'whale'];
        const setItem = vi.fn();
        const getItem = vi.fn().mockReturnValue(JSON.stringify({ v: 1, data: ids }));
        vi.stubGlobal('localStorage', { getItem, setItem });
        const storage = new StorageManager();
        expect(storage.load()).toEqual(['shark', 'whale']);
        getItem.mockReturnValue(JSON.stringify(ids));
        expect(storage.load()).toEqual(['shark', 'whale']);
        expect(JSON.parse(setItem.mock.calls[0][1]).data).toEqual(['shark', 'whale']);
        expect(storage.loadQuiz()).toEqual(['shark', 'whale']);
        vi.unstubAllGlobals();
    });
});

describe('初期読取だけ失敗した調査記録の保護と復旧', () => {
    const key = 'deepsea_captured_ids';
    const quizKey = key + '_quiz';
    const previous = JSON.stringify({ v: 1, data: ['shark', 'whale'] });
    const previousQuiz = JSON.stringify(['shark', 'whale']);
    function boundary(captured: string | null = previous, quiz: string | null = previousQuiz) {
        const raw = new Map<string, string>();
        if (captured !== null) raw.set(key, captured);
        if (quiz !== null) raw.set(quizKey, quiz);
        const denied = new Set<string>();
        const status = { denyWrite: false };
        const getItem = vi.fn((k: string) => {
            if (denied.has(k)) throw new Error('Synthetic read denied');
            return raw.get(k) ?? null;
        });
        const setItem = vi.fn((k: string, value: string) => {
            if (status.denyWrite) throw new Error('Synthetic write denied');
            raw.set(k, value);
        });
        vi.stubGlobal('localStorage', { getItem, setItem, removeItem: (k: string) => { raw.delete(k); } });
        return { storage: new StorageManager(), raw, denied, status, getItem, setItem };
    }

    it('図鑑・クイズを初期読取だけ拒否された間は書き換えない', () => {
        const x = boundary();
        try {
            x.denied.add(key); x.denied.add(quizKey);
            expect(x.storage.load()).toEqual([]);
            expect(x.storage.loadQuiz()).toEqual([]);
            expect(x.storage.save(['squid'])).toBe(false);
            expect(x.storage.saveQuiz(['squid'])).toBe(false);
            expect(x.raw.get(key)).toBe(previous);
            expect(x.raw.get(quizKey)).toBe(previousQuiz);
            expect(x.setItem).not.toHaveBeenCalled();
        } finally { vi.unstubAllGlobals(); }
    });

    it.each([previous, JSON.stringify(['shark', 'whale'])])('読取復旧後は旧形式でも既存IDと新しい発見を合算する', (saved) => {
        const x = boundary(saved);
        try {
            x.denied.add(key); x.storage.load(); x.denied.clear();
            expect(x.storage.save(['squid', 'shark'])).toBe(true);
            expect(JSON.parse(x.raw.get(key)!)).toEqual({ v: 1, data: ['shark', 'whale', 'squid'] });
            expect(x.storage.takeRecoveredCapturedIds()).toEqual(['shark', 'whale', 'squid']);
            expect(x.storage.takeRecoveredCapturedIds()).toBeNull();
        } finally { vi.unstubAllGlobals(); }
    });

    it('クイズ復旧時も重複を作らず、図鑑には書き込まない', () => {
        const x = boundary();
        try {
            x.denied.add(quizKey); x.storage.loadQuiz(); x.denied.clear();
            expect(x.storage.saveQuiz(['squid', 'shark'])).toBe(true);
            expect(JSON.parse(x.raw.get(quizKey)!)).toEqual(['shark', 'whale', 'squid']);
            expect(x.storage.takeRecoveredQuizIds()).toEqual(['shark', 'whale', 'squid']);
            expect(x.raw.get(key)).toBe(previous);
        } finally { vi.unstubAllGlobals(); }
    });

    it('読取復旧後の書込例外では合算フラグを維持し、次の操作で復旧する', () => {
        const x = boundary();
        try {
            x.denied.add(key); x.denied.add(quizKey);
            x.storage.load(); x.storage.loadQuiz(); x.denied.clear();
            x.status.denyWrite = true;
            expect(x.storage.save(['squid'])).toBe(false);
            expect(x.storage.saveQuiz(['squid'])).toBe(false);
            expect(x.raw.get(key)).toBe(previous);
            expect(x.raw.get(quizKey)).toBe(previousQuiz);
            x.status.denyWrite = false;
            expect(x.storage.save(['squid'])).toBe(true);
            expect(x.storage.saveQuiz(['squid'])).toBe(true);
            expect(JSON.parse(x.raw.get(key)!).data).toEqual(['shark', 'whale', 'squid']);
            expect(JSON.parse(x.raw.get(quizKey)!)).toEqual(['shark', 'whale', 'squid']);
        } finally { vi.unstubAllGlobals(); }
    });

    it('初期読取不能後に未知形式が残る場合は黙って置換しない', () => {
        const unknown = JSON.stringify({ v: 99, data: ['shark'] });
        const unknownQuiz = JSON.stringify({ future: ['shark'] });
        const x = boundary(unknown, unknownQuiz);
        try {
            x.denied.add(key); x.denied.add(quizKey);
            x.storage.load(); x.storage.loadQuiz(); x.denied.clear();
            expect(x.storage.save(['squid'])).toBe(false);
            expect(x.storage.saveQuiz(['squid'])).toBe(false);
            expect(x.raw.get(key)).toBe(unknown);
            expect(x.raw.get(quizKey)).toBe(unknownQuiz);
        } finally { vi.unstubAllGlobals(); }
    });

    it('読取が戻り保存先が空なら現在の発見だけを正常に保存する', () => {
        const x = boundary(null, null);
        try {
            x.denied.add(key); x.denied.add(quizKey);
            x.storage.load(); x.storage.loadQuiz(); x.denied.clear();
            expect(x.storage.save(['squid'])).toBe(true);
            expect(x.storage.saveQuiz(['squid'])).toBe(true);
            expect(JSON.parse(x.raw.get(key)!).data).toEqual(['squid']);
            expect(JSON.parse(x.raw.get(quizKey)!)).toEqual(['squid']);
        } finally { vi.unstubAllGlobals(); }
    });

    it('本人が明示的にリセットした後は消したIDを復活させない', () => {
        const x = boundary();
        try {
            x.denied.add(key); x.denied.add(quizKey);
            x.storage.load(); x.storage.loadQuiz(); x.denied.clear();
            expect(x.storage.clear()).toBe(true);
            expect(x.storage.save(['squid'])).toBe(true);
            expect(x.storage.saveQuiz(['squid'])).toBe(true);
            expect(JSON.parse(x.raw.get(key)!).data).toEqual(['squid']);
            expect(JSON.parse(x.raw.get(quizKey)!)).toEqual(['squid']);
        } finally { vi.unstubAllGlobals(); }
    });

    it('通常読取時は既存の保存操作と読取回数を変えない', () => {
        const x = boundary();
        try {
            const ids = x.storage.load();
            const n = x.getItem.mock.calls.length;
            expect(x.storage.save([...ids, 'squid'])).toBe(true);
            expect(x.getItem.mock.calls.length).toBe(n);
            expect(x.storage.takeRecoveredCapturedIds()).toBeNull();
        } finally { vi.unstubAllGlobals(); }
    });
});
