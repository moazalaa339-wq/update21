/* يكتب اسم المستودع (owner/repo) في إعدادات النشر وفي ملف إعدادات التحديث داخل البرنامج.
 * بيتشغّل تلقائياً في GitHub Actions (GITHUB_REPOSITORY) — أو يدوياً: GITHUB_REPOSITORY=owner/repo node set-publish.js
 */
const fs = require('fs');
const path = require('path');

const repo = process.env.GITHUB_REPOSITORY;
if (!repo || !repo.includes('/')) {
  console.error('GITHUB_REPOSITORY مش متحدد (لازم owner/repo)');
  process.exit(1);
}
const [owner, name] = repo.split('/');
const root = path.join(__dirname);

const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.build.publish = [{ provider: 'github', owner, repo: name, releaseType: 'release' }];
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

fs.writeFileSync(
  path.join(root, 'update-config.json'),
  JSON.stringify({ owner, repo: name }, null, 2) + '\n'
);
console.log('publish →', owner + '/' + name);

require('./gen-version.js');
