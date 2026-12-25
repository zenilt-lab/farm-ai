// Runs after "npx cap sync" (see package.json). The android folder is made fresh for every build.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const GRADLE = 'android/app/build.gradle';
const MANIFEST = 'android/app/src/main/AndroidManifest.xml';
const RUNNER_LIBS = '../../node_modules/@capacitor/background-runner/android/src/main/libs';
const BACKGROUND_LOCATION = 'android.permission.ACCESS_BACKGROUND_LOCATION';

function change(file, needed, edit) {
  const text = readFileSync(file, 'utf8');
  if (text.includes(needed)) return;
  const changed = edit(text);
  if (!changed.includes(needed)) throw new Error(`${file} could not be changed`);
  writeFileSync(file, changed);
}

if (existsSync(GRADLE)) {
  // The background check needs its small JavaScript engine
  change(GRADLE, RUNNER_LIBS, (text) => text.replace(/flatDir\s*\{/, (found) => `${found}\n        dirs '${RUNNER_LIBS}', 'libs'`));
  // It also asks to follow the phone's location all the time, which this app never does
  change(MANIFEST, BACKGROUND_LOCATION, (text) =>
    text
      .replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ')
      .replace('<application', `<uses-permission android:name="${BACKGROUND_LOCATION}" tools:node="remove" />\n\n    <application`)
  );
  console.log('Android project is ready for the background weather check');
}
