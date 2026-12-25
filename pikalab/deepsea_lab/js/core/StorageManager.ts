import { CONFIG } from './config.js';

// 保存値は外部入力として扱い、Setへ渡す前にID配列へ正規化する。
function normalizeIds(value: unknown): string[] {
    return Array.isArray(value)
        ? value.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : [];
}

export class StorageManager {
    private key: string;
    private version: number;
    private captureReadFailed = false;
    private quizReadFailed = false;
    private recoveredCapturedIds: string[] | null = null;
    private recoveredQuizIds: string[] | null = null;

    constructor() {
        this.key = CONFIG.STORAGE.KEY;
        this.version = CONFIG.STORAGE.VERSION;
    }

    load(): string[] {
        let raw: string | null;
        try {
            raw = localStorage.getItem(this.key);
            this.captureReadFailed = false;
        } catch (err) {
            this.captureReadFailed = true;
            console.error('Failed to load data from localStorage:', err);
            return [];
        }
        try {
            if (!raw) return [];

            const parsed = JSON.parse(raw);
            
            if (parsed && typeof parsed === 'object' && parsed.v === this.version) {
                return normalizeIds(parsed.data);
            }
            
            if (Array.isArray(parsed)) {
                const ids = normalizeIds(parsed);
                this.save(ids);
                return ids;
            }

            return [];
        } catch (err) {
            console.error('Failed to load data from localStorage:', err);
            return [];
        }
    }

    save(dataArray: string[]): boolean {
        this.recoveredCapturedIds = null;
        try {
            let next = dataArray;
            if (this.captureReadFailed) {
                const raw = localStorage.getItem(this.key);
                let prior: string[] = [];
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed)) prior = normalizeIds(parsed);
                    else if (parsed && parsed.v === this.version && Array.isArray(parsed.data)) prior = normalizeIds(parsed.data);
                    else return false;
                }
                next = Array.from(new Set([...prior, ...dataArray]));
            }
            const payload = {
                v: this.version,
                data: next
            };
            localStorage.setItem(this.key, JSON.stringify(payload));
            if (this.captureReadFailed) this.recoveredCapturedIds = next;
            this.captureReadFailed = false;
            return true;
        } catch (err) {
            console.error('Failed to save data to localStorage. Quota exceeded?', err);
            return false;
        }
    }

    takeRecoveredCapturedIds(): string[] | null {
        const recovered = this.recoveredCapturedIds;
        this.recoveredCapturedIds = null;
        return recovered;
    }

    loadQuiz(): string[] {
        let raw: string | null;
        try {
            raw = localStorage.getItem(this.key + '_quiz');
            this.quizReadFailed = false;
        } catch (err) {
            this.quizReadFailed = true;
            console.error('Failed to load quiz from localStorage:', err);
            return [];
        }
        try {
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return normalizeIds(parsed);
        } catch (err) {
            console.error('Failed to load quiz from localStorage:', err);
            return [];
        }
    }

    saveQuiz(solvedIds: string[]): boolean {
        this.recoveredQuizIds = null;
        try {
            let next = solvedIds;
            if (this.quizReadFailed) {
                const raw = localStorage.getItem(this.key + '_quiz');
                let prior: string[] = [];
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (!Array.isArray(parsed)) return false;
                    prior = normalizeIds(parsed);
                }
                next = Array.from(new Set([...prior, ...solvedIds]));
            }
            localStorage.setItem(this.key + '_quiz', JSON.stringify(next));
            if (this.quizReadFailed) this.recoveredQuizIds = next;
            this.quizReadFailed = false;
            return true;
        } catch (err) {
            console.error('Failed to save quiz to localStorage:', err);
            return false;
        }
    }

    takeRecoveredQuizIds(): string[] | null {
        const recovered = this.recoveredQuizIds;
        this.recoveredQuizIds = null;
        return recovered;
    }

    clear(): boolean {
        try {
            localStorage.removeItem(this.key);
            this.captureReadFailed = false;
            this.recoveredCapturedIds = null;
            localStorage.removeItem(this.key + '_quiz');
            this.quizReadFailed = false;
            this.recoveredQuizIds = null;
            return true;
        } catch (err) {
            console.error('Failed to clear localStorage:', err);
            return false;
        }
    }
}
