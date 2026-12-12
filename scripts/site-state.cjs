const { createInterface } = require('node:readline');
const { fs, read, imagePattern } = require('./site-common.cjs');
const { outputPath } = require('./site-output.cjs');

const stateFile = 'docs/build-state.json';
const sectorPattern = /^[A-Za-z0-9-]+$/;
const photoPathPattern = /^media\/[A-Za-z0-9-]+\/[^/\\]+$/;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isPhotoPath = name => photoPathPattern.test(name) && imagePattern.test(name);

function readState(root, initialize) {
  const target = outputPath(root, stateFile);
  if (!fs.existsSync(target)) {
    if (initialize) return null;
    throw Error(`${stateFile} is missing. Restore the last successful copy from Git or a backup. For a new site only, review all sources and run npm run build -- --initialize-state.`);
  }
  if (initialize) throw Error(`${stateFile} already exists. Run the build without --initialize-state.`);
  try {
    const state = JSON.parse(read(target));
    if (state?.version !== 1 || !Array.isArray(state.diaries) || !Array.isArray(state.sectors) ||
        !record(state.photos) || !record(state.descriptions) || state.diaryCount !== state.diaries.length ||
        state.photoCount !== Object.keys(state.photos).length || new Set(state.diaries).size !== state.diaries.length ||
        new Set(state.sectors).size !== state.sectors.length ||
        !state.diaries.every(name => typeof name === 'string' && /^database\/\d{6}\.html$/.test(name)) ||
        !state.sectors.every(name => typeof name === 'string' && sectorPattern.test(name)) ||
        !Object.entries(state.photos).every(([name, hash]) => isPhotoPath(name) && state.sectors.includes(name.split('/')[1]) &&
          typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash)) ||
        !Object.entries(state.descriptions).every(([name, value]) => Object.hasOwn(state.photos, name) && typeof value === 'string')) {
      throw Error('Invalid inventory structure.');
    }
    return state;
  } catch (error) {
    throw Error(`${stateFile}: ${error.message} Restore the last successful copy from Git or a backup.`);
  }
}

function inventoryDiff(previous, diaries, sectors, photos, descriptions) {
  const entries = [
    [previous?.diaries || [], diaries, 'diary'],
    [Object.keys(previous?.photos || {}), photos, 'photo'],
    [(previous?.sectors || []).map(name => `media/${name}/`), sectors.map(name => `media/${name}/`), 'sector']
  ];
  const added = [], removed = [];
  for (const [before, after, type] of entries) {
    const beforeNames = new Set(before), afterNames = new Set(after);
    added.push(...after.filter(name => !beforeNames.has(name)).map(name => `${name} (${type})`));
    removed.push(...before.filter(name => !afterNames.has(name)).map(name => `${name} (${type})`));
  }
  for (const [name, value] of Object.entries(previous?.descriptions || {})) {
    if (value && !descriptions.get(name)) removed.push(`${name} (photo description)`);
  }
  return { added, removed };
}

async function confirmRemovals() {
  if (!process.stdin.isTTY) return false;
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await new Promise(resolve => {
      prompt.once('close', () => resolve(false));
      prompt.once('SIGINT', () => resolve(false));
      prompt.question('Apply the build with the removals listed above? [y/N] ', answer => resolve(/^y(?:es)?$/i.test(answer.trim())));
    });
  } finally {
    prompt.close();
  }
}

function renderState(diaries, sectors, photos, descriptions) {
  return `${JSON.stringify({
    version: 1,
    diaryCount: diaries.length,
    photoCount: photos.size,
    diaries: [...diaries].sort(),
    sectors,
    photos: Object.fromEntries([...photos].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)),
    descriptions: Object.fromEntries([...photos.keys()].sort().filter(name => descriptions.get(name)).map(name => [name, descriptions.get(name)]))
  }, null, 2)}\n`;
}

module.exports = { stateFile, readState, inventoryDiff, confirmRemovals, renderState };
