# StudyFlow Android app

This folder contains the Capacitor Android wrapper for StudyFlow.

## Online updates with offline support

The installed APK includes a complete local copy of StudyFlow. When the app has internet access, it checks the public GitHub release `studyflow-ota-latest`, downloads a web bundle, verifies its SHA-256 checksum, and stores it on the device. The downloaded bundle is selected for the next app launch; the app does not interrupt a study session by reloading mid-session.

When the phone is offline, StudyFlow continues using the last installed local bundle. A fresh installation's bundled version also works offline before its first update. HTML, CSS, and JavaScript changes can be delivered this way. Native changes, such as adding or changing Capacitor plugins, require a new APK.

The native app deliberately does not register the website's PWA service worker. Capacitor Live Update manages local web bundles and rollback instead.

## User data

The app keeps its normal local StudyFlow storage. Live updates only replace the web asset bundle; they do not clear the app's localStorage. Keep a backup under **Settings → Download backup** before installing a new APK or making major changes.

## Build

The workflow `.github/workflows/build-android-apk.yml` builds the APK. The workflow `.github/workflows/publish-live-update.yml` publishes a self-hosted OTA bundle to the public GitHub release. No Capawesome Cloud account is required.

- App ID: `com.studyflow.app`
- Display name: `درس‌یار`
- Capacitor: `8.7.2`
- Live Update plugin: `8.9.0`
- Native version code: `4`
- Native version name: `1.3.0`
- Android vibration permission: enabled for timer alerts
- Exam records automatically count as completed at 8:00 AM on their exam date; past exams are hidden from the upcoming list.
