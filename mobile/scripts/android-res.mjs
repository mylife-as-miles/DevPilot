// Sable's look for the Android project Capacitor generates: dark launch, the mark as launcher,
// splash and notification icon (android-icons.mjs), the pairing deep link, permissions. Run after `cap add android`:
//   node scripts/android-res.mjs        (from mobile/; renders PNG icons with playwright-core from the repo root)
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { iconVectors, launcherPngs } from './android-icons.mjs';
import { shortcutResources } from './shortcuts-res.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const main = path.join(here, '..', 'android', 'app', 'src', 'main');
const res = path.join(main, 'res');
const BG = '#0C0C0E';
const INK = '#070708';

const w = (p, s) => {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, s);
};

// Vectors: the mark for the splash (108 box) and for notifications (24 box).
iconVectors(res);
w(
  path.join(res, 'drawable', 'splash.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/sable_ink"/>
    <item android:gravity="center" android:width="108dp" android:height="108dp" android:drawable="@drawable/splash_mark"/>
</layer-list>
`,
);
for (const d of readdirSync(res)) {
  if (/^drawable-(land|port)-/.test(d)) rmSync(path.join(res, d), { recursive: true, force: true });
}
rmSync(path.join(res, 'drawable', 'splash.png'), { force: true });
rmSync(path.join(res, 'drawable-v24', 'ic_launcher_foreground.xml'), { force: true });
rmSync(path.join(res, 'drawable', 'ic_launcher_background.xml'), { force: true });

w(
  path.join(res, 'values', 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${BG}</color>
    <color name="sable_ink">${INK}</color>
</resources>
`,
);
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
w(path.join(res, 'mipmap-anydpi-v26', 'ic_launcher.xml'), adaptive);
w(path.join(res, 'mipmap-anydpi-v26', 'ic_launcher_round.xml'), adaptive);

w(
  path.join(res, 'values', 'styles.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat.NoActionBar">
        <item name="colorPrimary">@color/sable_ink</item>
        <item name="colorPrimaryDark">@color/sable_ink</item>
        <item name="colorAccent">#F2F1EE</item>
        <item name="android:windowBackground">@color/sable_ink</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="android:windowBackground">@color/sable_ink</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="windowSplashScreenBackground">@color/sable_ink</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/splash_mark</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
        <item name="android:background">@drawable/splash</item>
    </style>
</resources>
`,
);

// Manifest: deep link, camera (pairing scan), notifications, cleartext to the home network, keyboard resize.
const mf = path.join(main, 'AndroidManifest.xml');
let m = readFileSync(mf, 'utf8');
if (!m.includes('android:scheme="sable"')) {
  m = m.replace(
    /(<category android:name="android.intent.category.LAUNCHER" \/>\s*<\/intent-filter>)/,
    `$1

            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="sable" android:host="pair" />
            </intent-filter>`,
  );
}
// The pairing token stays on the phone: no cloud or adb backup of the app's data.
m = m.replace('android:allowBackup="true"', 'android:allowBackup="false"');
if (!m.includes('usesCleartextTraffic')) m = m.replace('android:supportsRtl="true"', 'android:supportsRtl="true"\n        android:usesCleartextTraffic="true"');
if (!m.includes('windowSoftInputMode')) m = m.replace('android:launchMode="singleTask"', 'android:launchMode="singleTask"\n            android:windowSoftInputMode="adjustResize"');
for (const perm of ['android.permission.CAMERA', 'android.permission.POST_NOTIFICATIONS', 'android.permission.VIBRATE', 'android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_SPECIAL_USE', 'android.permission.REQUEST_INSTALL_PACKAGES']) {
  if (!m.includes(`${perm}"`)) m = m.replace('<uses-permission android:name="android.permission.INTERNET" />', `<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="${perm}" />`);
}
// The connection kept while a chat runs and the app is in the background (KeepAliveService.java).
if (!m.includes('KeepAliveService'))
  m = m.replace(
    '\n    </application>',
    `
        <!-- Keeps the connection while a chat runs and the app is in the background (KeepAliveService). -->
        <service
            android:name=".KeepAliveService"
            android:exported="false"
            android:foregroundServiceType="specialUse">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="Keeps the connection to the paired computer while an agent works, to tell the user when it is done or waits for an answer." />
        </service>
    </application>`,
  );
if (!m.includes('android.hardware.camera')) m = m.replace('<!-- Permissions -->', '<!-- Permissions -->\n    <uses-feature android:name="android.hardware.camera" android:required="false" />');
writeFileSync(mf, m);

// The app icon's shortcuts: "New chat", and the icons for the chats the app adds (shortcuts-res.mjs).
shortcutResources(main, path.join(here, '..', 'src', 'ui', 'icon-data.ts'));

// PNG launcher icons (legacy and adaptive foreground), drawn by headless Edge.
await launcherPngs(res);
console.log('android resources written');
