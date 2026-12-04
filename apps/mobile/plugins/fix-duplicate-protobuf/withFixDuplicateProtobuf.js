// Config plugin: resolve the duplicate protobuf class conflict between
// com.google.protobuf:protobuf-javalite (transitive dep) and
// com.google.firebase:protolite-well-known-types (self-contained, bundles the
// same com.google.protobuf classes). protolite-well-known-types supplies the
// classes, so protobuf-javalite is excluded from every configuration.
const {withDangerousMod} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const withGradleExclude = (config) => {
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const gradleFile = path.join(mod, 'app', 'build.gradle');
      let content = fs.readFileSync(gradleFile, 'utf8');
      const marker = 'configurations.all { exclude group: "com.google.protobuf", module: "protobuf-javalite" }';
      if (content.includes('protobuf-javalite')) return mod;
      // Append a top-level configurations block. Appending (not prepending)
      // keeps the required `plugins {}` block first in the script.
      if (content.includes('configurations.all')) return mod;
      content = content.replace(/\s*$/, '\n\n') + `${marker}\n`;
      fs.writeFileSync(gradleFile, content);
      return mod;
    },
  ]);
};

module.exports = (config) => withGradleExclude(config);
