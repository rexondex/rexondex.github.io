const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { commit } = require('./site-output.cjs');
const project = path.resolve(__dirname, '..'), fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-test-'));
const target = name => path.join(fixture, name), put = (name, text) => fs.writeFileSync(target(name), text);
const inventory = 'docs/build-state.json';
const readState = () => JSON.parse(fs.readFileSync(target(inventory), 'utf8'));
function snapshot() {
  return ['index.html','archive.html','pictures.html','database.js','pictures.js','sitemap.xml','database/261101.html',
    'database/261102.html', inventory, 'pictures/PIC-2.html', 'thumbnails/PIC-2/photo.jpg.webp',
    'thumbnails/PIC-1/photo.jpg.webp','thumbnails/PIC-1/another.jpg.webp'].map(name => fs.existsSync(target(name)) ? crypto.createHash('sha256').update(fs.readFileSync(target(name))).digest('hex') : '').join(':');
}
function build(expected = '', check = false, { args = [], input } = {}) {
  const before = snapshot();
  const preload = input === undefined ? [] : ['--require', target('test-tty.cjs')];
  const result = spawnSync(process.execPath, [...preload,path.join(__dirname,'build-static-site.cjs'),'--site-root',fixture,...(check ? ['--check'] : []),...args], { encoding:'utf8', input, timeout:20000 });
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  if (expected) {
    if (result.status === 0 || !output.includes(expected)) throw Error(`Expected failure '${expected}': ${output}`);
    if (snapshot() !== before) throw Error(`Failed build modified generated files: ${expected}`);
  } else if (result.status !== 0) throw Error(`Build failed: ${output}`);
  if (check && snapshot() !== before) throw Error('Check mode wrote generated files.');
  return output;
}
try {
  for (const name of ['database','media/PIC-1','pictures']) fs.mkdirSync(target(name), { recursive:true });
  for (const entry of fs.readdirSync(project,{withFileTypes:true})) {
    if (entry.isFile() && entry.name !== '.static-site-build.lock' && !/\.seo-(?:tmp|backup)-/.test(entry.name)) {
      fs.copyFileSync(path.join(project,entry.name),target(entry.name));
    }
  }
  put('test-tty.cjs', "Object.defineProperty(process.stdin, 'isTTY', { value: true });");
  const photo = fs.readdirSync(path.join(project,'media/PIC-1')).find(name => name.endsWith('.jpg'));
  fs.copyFileSync(path.join(project,'media/PIC-1',photo),target('media/PIC-1/photo.jpg'));
  put('database/261101.html','<p>Fixture diary.</p>');
  build('docs/build-state.json is missing');
  build('', false, { args: ['--initialize-state'] });
  if (!fs.existsSync(target('thumbnails/PIC-1/photo.jpg.webp'))) throw Error('Thumbnail not created.');
  assert.equal(readState().diaryCount, 1);
  assert.equal(readState().photoCount, 1);
  build('already exists', false, { args: ['--initialize-state'] });
  build('',true);
  // A Windows checkout can contain CRLF even though the builder emits LF.
  // Neither check mode nor a normal rebuild should alter otherwise identical files.
  const generated = ['index.html','archive.html','pictures.html','database.js','pictures.js','sitemap.xml','database/261101.html'];
  for (const name of generated) {
    const text = fs.readFileSync(target(name), 'utf8').replace(/\r?\n/g, '\r\n');
    put(name, text);
  }
  const beforeRebuild = snapshot();
  build('', true);
  build();
  if (snapshot() !== beforeRebuild) throw Error('Unchanged CRLF output was rewritten.');
  const beforeSecondBuild = snapshot();
  build();
  if (snapshot() !== beforeSecondBuild) throw Error('Repeated build changed generated files.');
  const index = fs.readFileSync(target('index.html'), 'utf8');
  put('index.html', index.replace('<link rel="canonical" href="https://rexondex.github.io/">', "<link\n  href = 'https://rexondex.github.io/' rel='canonical' >")
    .replace('<div id="app">', '<div\n  id = app>\n\n'));
  const formatted = snapshot();
  build('', true);
  build();
  if (snapshot() !== formatted) throw Error('Formatting-only HTML was rewritten.');
  put('index.html', index);
  const image = target('media/PIC-1/photo.jpg');
  fs.utimesSync(image, new Date(Date.now() + 10000), new Date(Date.now() + 10000));
  build('thumbnail(s) are missing or out of date', true);
  fs.utimesSync(image, new Date(), new Date());
  const thumbnail = 'thumbnails/PIC-1/photo.jpg.webp';
  put(thumbnail, 'broken thumbnail');
  build('invalid WebP', true);
  const repair = build();
  if (!repair.includes(`[UPDATED] ${thumbnail} (invalid WebP)`)) throw Error('Corrupt thumbnail repair was not reported.');
  build('', true);
  const original = fs.readFileSync(image);
  const olderThanThumbnail = new Date(fs.statSync(target(thumbnail)).mtimeMs - 5000);
  fs.writeFileSync(image, 'damaged original');
  fs.utimesSync(image, olderThanThumbnail, olderThanThumbnail);
  build('could not create', true);
  build('could not create');
  fs.writeFileSync(image, original);
  fs.utimesSync(image, olderThanThumbnail, olderThanThumbnail);
  build('', true);

  const stylesheet = fs.readFileSync(target('style.css'), 'utf8');
  put('style.css', `${stylesheet}\n.bad { color: red`);
  build('style.css:');
  put('style.css', stylesheet);
  put('database/2611.html', '<p>Wrong filename.</p>');
  build('database/2611.html');
  fs.rmSync(target('database/2611.html'));
  put('extra.html', '<p>Unmanaged page.</p>');
  if (!build('', true).includes('[WARN] extra.html')) throw Error('Unexpected root path was not reported.');
  fs.rmSync(target('extra.html'));
  put('.static-site-build.lock', 'fixture');
  build('a build is already running');
  fs.rmSync(target('.static-site-build.lock'));
  const runtime = fs.readFileSync(target('app.js'),'utf8');
  put('app.js',runtime.replace("['picture',", "['media',")); build('Navigation view');
  put('app.js',runtime.replace("picture: '<rect", "missingIcon: '<rect")); build('Navigation icon');
  put('app.js',runtime.replace("['feed', 'picture', 'calendar'", "['feed', 'media', 'calendar'")); build('showView list');
  put('app.js',runtime);
  put('database/261332.html','<p>Invalid date.</p>'); build('Invalid diary date'); fs.rmSync(target('database/261332.html'));
  const cleanDiary = fs.readFileSync(target('database/261101.html'),'utf8');
  put('database/261101.html',cleanDiary.replaceAll('Fixture diary.','<script>alert(1)</script>')); build('unsupported'); put('database/261101.html',cleanDiary);
  const diary = fs.readFileSync(target('database/261101.html'),'utf8');
  for (const content of ['<!-- note -->', '<div><br>&nbsp;</div>', '<p hidden>Hidden</p>']) {
    put('database/261101.html', content);
    build('empty body');
  }
  put('database/261101.html', '<img src="./media/PIC-1/photo.jpg" alt="">');
  build();
  put('database/261101.html', diary);
  fs.copyFileSync(image, target('media/PIC-1/another.jpg'));
  put('database/261101.html',diary.replaceAll('Fixture diary.',"Fixture diary.<img src='./media/PIC-1/missing.jpg' alt=''>")); build('Broken link');
  if (fs.existsSync(target('thumbnails/PIC-1/another.jpg.webp'))) throw Error('Failed validation published a queued thumbnail.');
  fs.rmSync(target('media/PIC-1/another.jpg'));
  put('database/261101.html',diary.replaceAll('Fixture diary.',"Fixture diary.<img src='./media/pic-1/photo.jpg' alt=''>")); build('Broken link');
  put('database/261101.html',diary.replace('<p>Fixture diary.</p>', '<p>Outer <p>Inner</p></p>')); build('Invalid HTML nesting');
  put('database/261101.html',diary.replace('<p>Fixture diary.</p>', '<p title="x > y">Fixture diary.</p><pre>one\n  two</pre>')); build(); build('', true);
  const preformatted = fs.readFileSync(target('archive.html'), 'utf8');
  put('archive.html', preformatted.replace('one\n  two</pre>', 'one\n two</pre>'));
  build('archive.html', true); build();
  if (fs.readFileSync(target('archive.html'), 'utf8') !== preformatted) throw Error('Meaningful preformatted text was not restored.');
  put('database/261101.html',diary); put('pictures/obsolete.html','<p>Old gallery.</p>'); build('Obsolete gallery'); fs.rmSync(target('pictures/obsolete.html'));
  put('archive.html', '<p>Damaged generated HTML.</p>'); build('archive.html',true); build(); build('',true);
  put('database.js','window.DIARY_FILES = [];'); build('out of date',true); build();
  fs.mkdirSync(target('picture')); build("Obsolete 'picture/'"); fs.rmSync(target('picture'),{recursive:true});
  const savedInventory = fs.readFileSync(target(inventory));
  put(inventory, '{}'); build('Invalid inventory structure');
  fs.writeFileSync(target(inventory), savedInventory);

  put('database/261102.html', '<p>Second fixture diary.</p>');
  fs.mkdirSync(target('media/PIC-2'));
  fs.copyFileSync(image, target('media/PIC-2/photo.jpg'));
  const photoManifest = fs.readFileSync(target('pictures.js'), 'utf8');
  put('pictures.js', photoManifest.replace('"descriptions": {}', '"descriptions": { "photo.jpg": "A saved caption" }'));
  assert.match(build(), /Added:/);
  assert.equal(readState().diaryCount, 2);
  assert.equal(readState().photoCount, 2);
  fs.rmSync(target('pictures.js'));
  build();
  assert.match(fs.readFileSync(target('pictures.js'), 'utf8'), /A saved caption/);
  const captioned = fs.readFileSync(target('pictures.js'), 'utf8');
  put('pictures.js', captioned.replace('A saved caption', ''));
  assert.match(build('Source removals require approval', true), /media\/PIC-1\/photo\.jpg \(photo description\)/);
  put('pictures.js', captioned);

  fs.renameSync(target('media/PIC-2/photo.jpg'), target('media/PIC-2/renamed.jpg'));
  const renamed = build('Source removals require approval', true);
  assert.match(renamed, /photos: 2 -> 2/);
  assert.match(renamed, /media\/PIC-2\/renamed\.jpg \(photo\)/);
  assert.match(renamed, /media\/PIC-2\/photo\.jpg \(photo\)/);
  fs.renameSync(target('media/PIC-2/renamed.jpg'), target('media/PIC-2/photo.jpg'));

  const secondDiary = fs.readFileSync(target('database/261102.html'));
  fs.rmSync(target('database/261102.html'));
  fs.rmSync(target('media/PIC-2/photo.jpg'));
  fs.rmdirSync(target('media/PIC-2'));
  const blocked = build('Source removals require approval', true);
  assert.match(blocked, /database\/261102\.html \(diary\)/);
  assert.match(blocked, /media\/PIC-2\/photo\.jpg \(photo\)/);
  assert.doesNotMatch(blocked, /\[y\/N\]/);
  build('Source removals require approval');
  assert.match(build('Build cancelled', false, { input: 'n\n' }), /\[y\/N\]/);
  build('Build cancelled', false, { input: '' });
  put('database/261101.html','<p><a href="./database/261102.html">Still referenced</a></p>');
  build('Broken link', false, { input: 'y\n' });
  put('database/261101.html', diary);
  const accepted = build('', false, { input: 'Y\n' });
  assert.match(accepted, /\[REMOVED\] pictures\/PIC-2\.html/);
  assert.equal(fs.existsSync(target('thumbnails/PIC-2/photo.jpg.webp')), false);
  assert.equal(readState().diaryCount, 1);
  assert.equal(readState().photoCount, 1);
  build('', true);

  fs.writeFileSync(target('database/261102.html'), secondDiary);
  build();
  fs.rmSync(target('database/261102.html'));
  build('', false, { args: ['--allow-removals'] });
  assert.equal(readState().diaryCount, 1);
  const beforeRollback = snapshot(), rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (to === target(inventory)) throw Error('simulated inventory write failure');
    return rename(from, to);
  };
  try {
    assert.throws(() => commit([{ target: target(thumbnail), content: null }, { target: target(inventory), content: '{}' }]), /Existing outputs restored/);
  } finally { fs.renameSync = rename; }
  assert.equal(snapshot(), beforeRollback);
  build('', true);
  console.log('PASS: generation, thumbnails, validation, removal confirmation, inventory, photo description recovery and rollback.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { fs.rmSync(fixture,{recursive:true,force:true}); }
