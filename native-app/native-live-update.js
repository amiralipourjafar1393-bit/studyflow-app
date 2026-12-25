import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { LiveUpdate } from '@capawesome/capacitor-live-update';

const UPDATE_MANIFEST_URL = 'https://amiralipourjafar1393-bit.github.io/studyflow-app/native-update.json';
const UPDATE_BASE_URL = 'https://amiralipourjafar1393-bit.github.io/studyflow-app/native-updates/';
const NATIVE_VERSION_CODE = 2;
const CHECK_KEY = 'studyflow-native-live-update-last-check';
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
let updateCheckPromise = null;
let appReady = false;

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
    url: UPDATE_MANIFEST_URL,
    headers: { Accept: 'application/json' },
    connectTimeout: 15000,
    readTimeout: 15000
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
  if (!appReady || !navigator.onLine || !shouldCheck(force)) return;
  if (updateCheckPromise) return updateCheckPromise;
  updateCheckPromise = (async () => {
    try {
      const metadata = await fetchLatestMetadata();
      const current = await LiveUpdate.getCurrentBundle();
      const next = await LiveUpdate.getNextBundle();
      if (current.bundleId === metadata.bundleId || next.bundleId === metadata.bundleId) {
        markCheckTime();
        return;
      }

      const downloaded = await LiveUpdate.getDownloadedBundles();
      if (!downloaded.bundleIds.includes(metadata.bundleId)) {
        await LiveUpdate.downloadBundle({
          url: metadata.downloadUrl,
          bundleId: metadata.bundleId,
          artifactType: 'zip',
          checksum: metadata.checksum
        });
      }

      await LiveUpdate.setNextBundle({ bundleId: metadata.bundleId });
      markCheckTime();
      window.dispatchEvent(new CustomEvent('studyflow-native-update-ready', {
        detail: { bundleId: metadata.bundleId }
      }));
    } catch (error) {
      console.info('[StudyFlow] Live update check skipped:', error?.message || error);
    } finally {
      updateCheckPromise = null;
    }
  })();
  return updateCheckPromise;
}

async function initializeLiveUpdates() {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  try {
    await LiveUpdate.ready();
    appReady = true;
    await checkForUpdates(false);
    window.addEventListener('online', () => checkForUpdates(true));
    window.addEventListener('focus', () => checkForUpdates(false));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) checkForUpdates(false);
    });
    window.setInterval(() => checkForUpdates(false), CHECK_INTERVAL_MS);
  } catch (error) {
    console.warn('[StudyFlow] Live Update initialization failed:', error?.message || error);
  }
}

void initializeLiveUpdates();
