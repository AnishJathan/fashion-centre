#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."

if [ -z "$(printenv JAVA_HOME)" ] || ! "$JAVA_HOME/bin/javac" -version 2>&1 | grep -Eq '^javac 17([.]|$)'; then
  echo 'Set JAVA_HOME to an installed JDK 17 before building the Android preview.' >&2
  exit 1
fi

export NODE_ENV=production
npx --no-install expo prebuild --platform android --no-install

# React Native's included Gradle build requests Java 17. The preview supplies it
# via JAVA_HOME and can skip the optional Foojay provisioning plugin.
settings=node_modules/@react-native/gradle-plugin/settings.gradle.kts
backup=$(mktemp)
cp "$settings" "$backup"
restore_settings() {
  cp "$backup" "$settings"
  rm -f "$backup"
}
trap restore_settings EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

node --input-type=module - "$settings" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';

const path = process.argv[2];
const settings = readFileSync(path, 'utf8');
const resolver = /^plugins \{ id\("org\.gradle\.toolchains\.foojay-resolver-convention"\)\.version\("1\.0\.0"\) \}\r?\n/m;
const updated = settings.replace(resolver, '');
if (updated.includes('org.gradle.toolchains.foojay-resolver')) {
  throw new Error('React Native changed its Foojay plugin declaration. Review the Android preview build script.');
}
writeFileSync(path, updated);
JS

(
  cd android
  ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a \
    -Dorg.gradle.java.installations.auto-download=false --max-workers=2
)
