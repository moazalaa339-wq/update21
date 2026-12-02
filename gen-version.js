/* يكتب version.js من package.json — مصدر واحد لرقم الإصدار في كل واجهات المحرك.
 * بيتشغّل تلقائي قبل start/dist (npm pre-scripts)، ومن set-publish.js في الريليس، ومن تحضير الموبايل. */
const fs = require('fs');
const path = require('path');
const version = require('./package.json').version;
fs.writeFileSync(path.join(__dirname, 'version.js'), 'window.HAWA_VERSION = ' + JSON.stringify(version) + ';\n');
console.log('version.js →', version);
