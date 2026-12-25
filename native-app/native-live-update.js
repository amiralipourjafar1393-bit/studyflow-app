import { Capacitor } from '@capacitor/core';
import { LiveUpdate } from '@capawesome/capacitor-live-update';

const RELEASE_API = 'https://api.github.com/repos/amiralipourjafar1393-bit/studyflow-app/releases/tags/studyflow-ota-latest';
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
  const response = await fetch(RELEASE_API, {
    method: 'GET',
    cache: 'no-store',
    headers: { Accept: 'application/vnd.github+json' }
  });
  if (!response.ok) throw new Error('Update manifest request failed: ' + response.status);
  const release = await response.json();
  if (release.tag_name !== 'studyflow-ota-latest' || typeof release.body !== 'string') {
    throw new Error('Invalid StudyFlow update release');
  }
  const metadata = JSON.parse(release.body);
  const asset = Array.isArray(release.assets)
    ? release.assets.find(item => item.name === 'studyflow-web.zip')
    : null;
  const expectedUrl = 'https://github.com/amiralipourjafar1393-bit/studyflow-app/releases/download/studyflow-ota-latest/studyflow-web.zip';
  if (
    metadata.schemaVersion !== 1 ||
    typeof metadata.bundleId !== 'string' ||
    !/^[a-f0-9]{40}$/.test(metadata.bundleId) ||
    Number(metadata.minimumNativeVersionCode) > NATIVE_VERSION_CODE ||
    metadata.artifactType !== 'zip' ||
    metadata.downloadUrl !== expectedUrl ||
    !asset ||
    asset.browser_download_url !== expectedUrl ||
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
      markCheckTime();

      const current = await LiveUpdate.getCurrentBundle();
      const next = await LiveUpdate.getNextBundle();
      if (current.bundleId === metadata.bundleId || next.bundleId === metadata.bundleId) return;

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
  } catch (error) {
    console.warn('[StudyFlow] Live Update initialization failed:', error?.message || error);
  }
}

void initializeLiveUpdates();
