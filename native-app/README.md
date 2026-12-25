# StudyFlow Android app

This folder contains the Capacitor wrapper used to package the StudyFlow web app as an installable Android APK.

## Build

The GitHub Actions workflow `.github/workflows/build-android-apk.yml` creates an Android debug APK from the current repository web files. The app bundles the web UI locally inside the APK; it is not a Chrome home-screen shortcut.

## Data migration

The installed Android app has its own local storage, separate from the website/Chrome. Before first use, export a backup in the website under **Settings → Download backup**. Install the APK, open StudyFlow, then use **Settings → Restore data** to import that backup. Keep the website and its backup until the migration is confirmed.

## Build details

- App ID: `com.studyflow.app`
- Display name: `درس‌یار`
- Capacitor: `8.7.2`
- Minimum Android API: 26 (Android 8.0)
