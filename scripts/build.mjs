import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const android = join(root, 'android');
const release = join(root, 'release');
const require = createRequire(import.meta.url);
const args = process.argv.slice(2);

if (args.length > 1 || (args.length === 1 && !['--windows', '--android'].includes(args[0]))) {
  console.error('Usage: npm run build [-- --windows | --android]');
  process.exit(1);
}

function run(command, args, cwd = root) {
  const { status, signal, error } = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (error || signal) console.error(error?.message ?? `${command} stopped by ${signal}`);
  if (status !== 0) process.exit(status ?? 1);
}

function runCli(packageName, binName, ...args) {
  const manifest = require.resolve(`${packageName}/package.json`);
  run(process.execPath, [join(dirname(manifest), require(manifest).bin[binName]), ...args]);
}

if (args[0] !== '--windows') {
  console.log('\nBuilding Android release APK');
  runCli('vite', 'vite', 'build');
  runCli('@capacitor/cli', 'cap', 'sync', 'android');
  if (process.platform === 'win32') {
    run('cmd.exe', ['/d', '/c', 'gradlew.bat', ':app:assembleRelease'], android);
  } else {
    run('sh', ['./gradlew', ':app:assembleRelease'], android);
  }
  mkdirSync(release, { recursive: true });
  const suffix = process.env.THEIA_ANDROID_KEYSTORE ? '' : '-unsigned';
  const apk = join(release, `Theia-Monitor-android-release${suffix}.apk`);
  copyFileSync(join(android, 'app/build/outputs/apk/release', `app-release${suffix}.apk`), apk);
  console.log(`Android APK: ${apk}`);
}

if (args[0] !== '--android') {
  console.log('\nBuilding Windows x64 EXEs');
  runCli('vite', 'vite', 'build', '--mode', 'desktop');
  runCli('electron-builder', 'electron-builder', '--win', '--x64');
}
