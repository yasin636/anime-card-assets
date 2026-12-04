// ESM loader: transforms .ts/.tsx with babel (typescript + react classic runtime)
// and redirects native/expo/leaf-UI specifiers to test stubs.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const presetTs = require('@babel/preset-typescript');
const presetReact = require('@babel/preset-react');

// Bare specifier → stub file (relative to this loader).
const STUBS = {
  'react-native': './stubs/react-native.tsx',
  '@react-native-async-storage/async-storage': './stubs/async-storage.ts',
  '@react-native-firebase/auth': './stubs/firebase-auth.ts',
  'expo-crypto': './stubs/expo-crypto.ts',
  '@expo/vector-icons': './stubs/vector-icons.tsx',
  'expo-linear-gradient': './stubs/linear-gradient.tsx',
  'react-native-safe-area-context': './stubs/safe-area.tsx',
  '@react-navigation/native': './stubs/navigation.ts',
  'expo-clipboard': './stubs/clipboard.ts',
  'expo-image-picker': './stubs/image-picker.ts',
  'expo-image-manipulator': './stubs/image-manipulator.ts',
  'react-native-svg': './stubs/svg.tsx',
};

// Resolved-file basename → stub file. CommentThread stays real (trivial prop passthrough).
const PATH_STUBS = {
  'SharePanel.tsx': './stubs/leaf.tsx',
  'DailyMissions.tsx': './stubs/leaf.tsx',
  'ReactionPopover.tsx': './stubs/leaf.tsx',
  'FeedMedia.tsx': './stubs/leaf.tsx',
  'CollectionScreens.tsx': './stubs/leaf.tsx',
  'ArenaVisuals.tsx': './stubs/leaf.tsx',
  'Sheet.tsx': './stubs/sheet.tsx',
  'Avatar.tsx': './stubs/leaf.tsx',
  'forms.tsx': './stubs/forms.tsx',
  'AuthProvider.tsx': './stubs/auth.ts',
  'AudioProvider.tsx': './stubs/audio.ts',
  'AIProvider.tsx': './stubs/ai.ts',
  'profile.ts': './stubs/profile.ts',
  'PhotoUploader.tsx': './stubs/photo-uploader.tsx',
};

function stubUrl(rel) {
  return pathToFileURL(new URL(rel, import.meta.url).pathname).href;
}

export async function resolve(specifier, context, nextResolve) {
  if (STUBS[specifier]) {
    return {url: stubUrl(STUBS[specifier]), shortCircuit: true};
  }
  try {
    const r = await nextResolve(specifier, context);
    if (r.url.startsWith('file:')) {
      const p = new URL(r.url).pathname;
      for (const [key, stub] of Object.entries(PATH_STUBS)) {
        if (p.endsWith('/' + key)) {
          return {url: stubUrl(stub), shortCircuit: true};
        }
      }
    }
    return r;
  } catch (err) {
    // Extensionless relative imports (../src/...): try .tsx then .ts.
    if (specifier.startsWith('.') && context.parentURL) {
      for (const ext of ['.tsx', '.ts']) {
        try {
          const r = await nextResolve(specifier + ext, context);
          if (r.url.startsWith('file:')) {
            const p = new URL(r.url).pathname;
            for (const [key, stub] of Object.entries(PATH_STUBS)) {
              if (p.endsWith('/' + key)) {
                return {url: stubUrl(stub), shortCircuit: true};
              }
            }
          }
          return r;
        } catch {
          // try next extension
        }
      }
    }
    throw err;
  }
}

export async function load(url, context, nextLoad) {
  if (/\.(tsx|ts)$/.test(url) && !url.includes('/node_modules/')) {
    const code = readFileSync(new URL(url), 'utf8');
    const out = babel.transformSync(code, {
      filename: url,
      babelrc: false,
      configFile: false,
      presets: [
        [presetTs, {isTSX: true, allExtensions: true}],
        [presetReact, {runtime: 'classic'}],
      ],
    });
    return {format: 'module', source: out.code, shortCircuit: true};
  }
  return nextLoad(url, context);
}
