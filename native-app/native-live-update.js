import { Capacitor, CapacitorHttp } from '@capacitor/core';

window.StudyFlowNativeApp = true;
import { LiveUpdate } from '@capawesome/capacitor-live-update';

const UPDATE_MANIFEST_URL = 'https://amiralipourjafar1393-bit.github.io/studyflow-app/native-update.json';
const UPDATE_BASE_URL = 'https://amiralipourjafar1393-bit.github.io/studyflow-app/native-updates/';
const NATIVE_VERSION_CODE = 2;
const CHECK_KEY = 'studyflow-native-live-update-last-check-v2:native';
const CHECK_INTERVAL_MS = 10 * 60 * 1000;
let updateCheckPromise = null;
let appReady = false;
let retryTimer = null;
let retryAttempts = 0;

function publishStatus(state, message, extra = {}) {
  const payload = { state, message, checkedAt: Date.now(), ...extra };
  try { localStorage.setItem('studyflow-native-update-status-v2:native', JSON.stringify(payload)); } catch {}
  window.dispatchEvent(new CustomEvent('studyflow-native-update-status', { detail: payload }));
}

function scheduleRetry() {
  if (retryTimer || retryAttempts >= 3) return;
  const delays = [10000, 30000, 60000];
  const delay = delays[retryAttempts] || 60000;
  retryAttempts += 1;
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    void checkForUpdates(true);
  }, delay);
}

function markCheckTime() {
  try {
    localStorage.setItem(CHECK_KEY, String(Date.now()));
  } catch {}
}

function shouldCheck(force) {
  if (force) return true;
  try {
    const last = Number(localStorage.getItem(CHECK_KEY) || 0);
    return !last || Date.now() - last >= CHECK_INTERVAL_MS;
  } catch {
    return true;
  }
}

async function fetchLatestMetadata() {
  const response = await CapacitorHttp.get({
    url: UPDATE_MANIFEST_URL + '?t=' + Date.now(),
    headers: { Accept: 'application/json', 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
    responseType: 'json',
    connectTimeout: 20000,
    readTimeout: 20000
  });
  if (response.status !== 200) {
    throw new Error('Update manifest request failed: ' + response.status);
  }
  const metadata = typeof response.data === 'string'
    ? JSON.parse(response.data)
    : response.data;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new Error('Invalid StudyFlow update manifest');
  }
  const expectedUrl = UPDATE_BASE_URL + metadata.bundleId + '/studyflow-web.zip';
  if (
    metadata.schemaVersion !== 1 ||
    typeof metadata.bundleId !== 'string' ||
    !/^[a-f0-9]{40}$/.test(metadata.bundleId) ||
    !Number.isInteger(metadata.minimumNativeVersionCode) ||
    metadata.minimumNativeVersionCode > NATIVE_VERSION_CODE ||
    metadata.minimumNativeVersionCode < 1 ||
    metadata.artifactType !== 'zip' ||
    metadata.downloadUrl !== expectedUrl ||
    !metadata.downloadUrl.startsWith(UPDATE_BASE_URL) ||
    typeof metadata.checksum !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(metadata.checksum)
  ) {
    throw new Error('StudyFlow update metadata validation failed');
  }
  return metadata;
}

async function checkForUpdates(force = false) {
  if (!appReady || !shouldCheck(force)) return;
  if (updateCheckPromise) return updateCheckPromise;
  updateCheckPromise = (async () => {
    publishStatus('checking', 'در حال بررسی نسخهٔ تازهٔ درس‌یار...');
    try {
      const metadata = await fetchLatestMetadata();
      const current = await LiveUpdate.getCurrentBundle();
      const next = await LiveUpdate.getNextBundle();
      if (current.bundleId === metadata.bundleId) {
        markCheckTime();
        retryAttempts = 0;
        publishStatus('upToDate', 'درس‌یار به‌روز است.', { bundleId: metadata.bundleId });
        return;
      }
      if (next.bundleId === metadata.bundleId) {
        markCheckTime();
        retryAttempts = 0;
        publishStatus('pending', 'نسخهٔ تازه آماده است؛ برنامه را یک‌بار کامل ببند و دوباره باز کن.', { bundleId: metadata.bundleId });
        return;
      }

      const downloaded = await LiveUpdate.getDownloadedBundles();
      if (!downloaded.bundleIds.includes(metadata.bundleId)) {
        publishStatus('checking', 'نسخهٔ تازه پیدا شد؛ در حال دریافت آن...');
        await LiveUpdate.downloadBundle({
          url: metadata.downloadUrl,
          bundleId: metadata.bundleId,
          artifactType: 'zip',
          checksum: metadata.checksum
        });
      }

      await LiveUpdate.setNextBundle({ bundleId: metadata.bundleId });
      markCheckTime();
      retryAttempts = 0;
      publishStatus('downloaded', 'نسخهٔ تازه دریافت شد؛ برای اعمال آن برنامه را یک‌بار کامل ببند و دوباره باز کن.', { bundleId: metadata.bundleId });
      window.dispatchEvent(new CustomEvent('studyflow-native-update-ready', {
        detail: { bundleId: metadata.bundleId }
      }));
    } catch (error) {
      const message = error?.message || String(error);
      console.warn('[StudyFlow] Live update check failed:', message);
      publishStatus('error', 'دریافت نسخهٔ جدید انجام نشد.', { error: message });
      scheduleRetry();
    } finally {
      updateCheckPromise = null;
    }
  })();
  return updateCheckPromise;
}

async function initializeLiveUpdates() {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    publishStatus('unsupported', 'برای دریافت خودکار تغییرات، از نسخهٔ نصب‌شدهٔ اندروید استفاده کن.');
    return;
  }
  try {
    const ready = await LiveUpdate.ready();
    appReady = true;
    window.StudyFlowLiveUpdateCheck = () => checkForUpdates(true);
    window.addEventListener('studyflow-force-live-update', () => checkForUpdates(true));
    window.addEventListener('online', () => checkForUpdates(true));
    window.addEventListener('focus', () => checkForUpdates(true));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void checkForUpdates(true);
    });
    window.setInterval(() => checkForUpdates(false), CHECK_INTERVAL_MS);
    if (ready.rollback) {
      publishStatus('starting', 'نسخهٔ قبلی بازیابی شد؛ در حال بررسی نسخهٔ تازه...');
    } else {
      publishStatus('checking', 'سامانهٔ به‌روزرسانی آماده شد.');
    }
    await checkForUpdates(true);
    window.setTimeout(() => checkForUpdates(true), 10000);
  } catch (error) {
    const message = error?.message || String(error);
    console.warn('[StudyFlow] Live Update initialization failed:', message);
    publishStatus('error', 'راه‌اندازی به‌روزرسانی انجام نشد.', { error: message });
  }
}

void initializeLiveUpdates();
