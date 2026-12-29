export function loadProfile(): boolean;
export function isProfileReadUnavailable(): boolean;
export function isTemporaryProfile(): boolean;
export function beginTemporaryProfile(): boolean;
export function syncExternalProfilePreferences(): boolean;
export function syncExternalProfileRecords(): boolean;
export function waitForProfileReady(): Promise<boolean>;
export function rememberLabVisit(appId: string, appName: string, url: string, missionDate: string): void;
