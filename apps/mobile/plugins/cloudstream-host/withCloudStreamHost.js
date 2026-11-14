/**
 * Expo config plugin: injects a limited CloudStream-compatible provider host
 * into the generated Android project.
 *
 * Uses `withDangerousMod` for all file operations (predictable, no dependence
 * on the versioned `mod` helper API):
 *  - Adds the JitPack repository to android/settings.gradle (CloudStream
 *    library-android is published there).
 *  - Adds `com.github.recloudstream.cloudstream:library-android:4.8.0` to
 *    android/app/build.gradle.
 *  - Writes the native Kotlin host + RN bridge module into app source.
 *  - Registers the native module package in MainApplication.
 *
 * LIMITED host: loads provider(s) explicitly provided to it; no marketplace,
 * no arbitrary repo install, no auto-update, no DNS-block bypass. Plugin code
 * runs in-process (PathClassLoader); the bridge exposes only a bounded data
 * interface and never passes host accounts/secrets to plugin code
 * (interface-bounded isolation, not a security sandbox).
 *
 * Licence: CloudStream library is GPLv3. This plugin reuses the library via a
 * declared dependency; GPL notices are preserved (see NOTICE-CLOUDSTREAM.md).
 *
 * NOTE: This file is CommonJS (.js) because app.config.js loads config plugins
 * via Node's native require(), which cannot resolve TypeScript (.ts) files.
 */
const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const CLOUDSTREAM_GROUP = 'com.github.recloudstream.cloudstream';
const CLOUDSTREAM_ARTIFACT = 'library-android';
const CLOUDSTREAM_VERSION = '4.8.0';
const CLOUDSTREAM_DEP = `${CLOUDSTREAM_GROUP}:${CLOUDSTREAM_ARTIFACT}:${CLOUDSTREAM_VERSION}`;
const JITPACK_URL = 'https://jitpack.io';
const HOST_PACKAGE = 'com.yasin636.cloudstream';
const HOST_PACKAGE_CLASS = 'CloudStreamHostPackage';
const HOST_PACKAGE_REF = `new ${HOST_PACKAGE}.${HOST_PACKAGE_CLASS}()`;

/** Native Kotlin sources written into the Android project.
 *  HOST_PACKAGE is a Java package name (com.yasin636.cloudstream); convert to
 *  a directory path (com/yasin636/cloudstream) for the file location. */
const HOST_PKG_DIR = HOST_PACKAGE.replace(/\./g, '/');
const NATIVE_FILES = [
  {
    rel: `android/app/src/main/java/${HOST_PKG_DIR}/CloudStreamHostModule.kt`,
    contents: fs.readFileSync(path.join(__dirname, 'native', 'CloudStreamHostModule.kt'), 'utf8'),
  },
  {
    rel: `android/app/src/main/java/${HOST_PKG_DIR}/CloudStreamHostPackage.kt`,
    contents: fs.readFileSync(path.join(__dirname, 'native', 'CloudStreamHostPackage.kt'), 'utf8'),
  },
];

function readText(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function writeText(filePath, contents) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents, 'utf8');
}

/** Add JitPack repository to settings.gradle (idempotent).
 *  Expo 54 generates Groovy settings.gradle (not .kts) and may not include a
 *  dependencyResolutionManagement block, so fall back to appending one. */
function injectJitPackRepo(settingsPath) {
  if (!fs.existsSync(settingsPath)) return;
  const content = readText(settingsPath);
  if (content.includes(JITPACK_URL)) return;
  const block = `\n    maven {\n        url = uri("${JITPACK_URL}")\n        content {\n            includeGroup("${CLOUDSTREAM_GROUP}")\n        }\n    }\n`;
  // Prefer dependencyResolutionManagement { repositories { ... } } if present.
  let updated = content.replace(
    /(dependencyResolutionManagement\s*\{[\s\S]*?repositories\s*\{)/,
    (_m, p1) => `${p1}${block}`,
  );
  // Fallback: append a dependencyResolutionManagement block at end of file.
  if (updated === content) {
    updated = `${content.trimEnd()}\ndependencyResolutionManagement {\n    repositories {\n${block}    }\n}\n`;
  }
  writeText(settingsPath, updated);
}

/** Add CloudStream library dependency to app/build.gradle (idempotent).
 *  Expo 54 generates Groovy build.gradle (not .kts). */
function injectDependency(appGradlePath) {
  if (!fs.existsSync(appGradlePath)) return;
  const content = readText(appGradlePath);
  if (content.includes(CLOUDSTREAM_DEP)) return;
  const block = `\ndependencies {\n    implementation("${CLOUDSTREAM_DEP}")\n}\n`;
  writeText(appGradlePath, `${content.trimEnd()}\n${block}`);
}

/** Register the native module package in MainApplication (idempotent).
 *  Expo 54 / RN 0.7x generates a PackageList(this).packages.apply { ... } block
 *  in MainApplication.kt; inject the package add() call inside that block.
 *  Fallback to the legacy Arrays.asList( pattern for Java/older templates. */
function injectPackage(mainAppPath) {
  if (!fs.existsSync(mainAppPath)) return;
  const content = readText(mainAppPath);
  if (content.includes(HOST_PACKAGE_REF) || content.includes(`add(${HOST_PACKAGE_CLASS}())`)) return;
  // Kotlin: PackageList(this).packages.apply { ... }
  let updated = content.replace(
    /(PackageList\(this\)\.packages\.apply\s*\{)/,
    (_m, p1) => `${p1}\n              add(${HOST_PACKAGE_CLASS}())`,
  );
  // Java / legacy: Arrays.asList( ... )
  if (updated === content) {
    updated = content.replace(
      /(Arrays\.(?:<ReactPackage>)?asList\()/,
      (_m, p1) => `${p1}\n            ${HOST_PACKAGE_REF},`,
    );
  }
  writeText(mainAppPath, updated);
}

function withCloudStreamHost(config) {
  return withDangerousMod(config, [
    'android',
    async (arg) => {
      // config-plugins 54.x passes projectRoot inside modRequest, not on the
      // action arg directly.
      const { projectRoot } = arg.modRequest;
      // 1. Write native Kotlin sources.
      for (const file of NATIVE_FILES) {
        writeText(path.join(projectRoot, file.rel), file.contents);
      }
      // 2. JitPack repository. Expo 54 generates Groovy settings.gradle under android/.
      const settingsGradle = path.join(projectRoot, 'android', 'settings.gradle');
      injectJitPackRepo(settingsGradle);
      // 3. CloudStream library dependency. Expo 54 generates Groovy build.gradle under android/app/.
      const appBuildGradle = path.join(projectRoot, 'android', 'app', 'build.gradle');
      injectDependency(appBuildGradle);
      // 4. Register the native package in MainApplication (.java or .kt).
      const mainAppJava = path.join(
        projectRoot,
        'android',
        'app',
        'src',
        'main',
        'java',
        'com',
        'yasin636',
        'animemetahub',
        'MainApplication.java',
      );
      const mainAppKotlin = mainAppJava.replace('.java', '.kt');
      if (fs.existsSync(mainAppJava)) injectPackage(mainAppJava);
      else if (fs.existsSync(mainAppKotlin)) injectPackage(mainAppKotlin);
      // config-plugins passes the config (with modRequest/modResults) as the
      // action argument; it must be returned so the mod chain continues.
      return arg;
    },
  ]);
}

// config-plugins resolveConfigPluginExport requires the module to export a
// function directly (module.exports must be a function, or have a .default
// function). app.config.js also destructures { withCloudStreamHost } via
// Node require(), so attach the named property too.
module.exports = withCloudStreamHost;
module.exports.withCloudStreamHost = withCloudStreamHost;
