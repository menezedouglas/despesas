import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { readConfiguration, resolveConfigurationPath, type ConfigurationPaths } from '../electron/environment';

const directories: string[] = [];
const prefix = 'despesas-configuration-files-';

afterEach(() => {
  for (const directory of directories.splice(0)) {
    const target = resolve(directory), child = relative(resolve(tmpdir()), target);
    if (!child || child.startsWith('..') || isAbsolute(child) || !basename(target).startsWith(prefix)) {
      throw new Error('Refusing to remove a configuration fixture outside its temporary directory.');
    }
    rmSync(target, { recursive: true, force: true });
  }
});

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  directories.push(directory);
  const profile = join(directory, 'profile'), working = join(directory, 'working'), application = join(directory, 'application');
  for (const path of [profile, working, application]) mkdirSync(path);
  const paths: ConfigurationPaths = {
    packaged: true,
    userDataDirectory: profile,
    workingDirectory: working,
    executablePath: join(application, 'Despesas.exe')
  };
  return {
    directory, profile, working, application, paths,
    profileEnv: join(profile, '.env'), legacy: join(profile, 'config.env'),
    workingEnv: join(working, '.env'), adjacent: join(application, '.env')
  };
}

function file(path: string, content = 'APP_ENV=personal\n') {
  writeFileSync(path, content);
  return path;
}

describe('configuration file selection', () => {
  it('prefers the installed profile .env and reads only that file rather than merging legacy credentials', () => {
    const f = fixture();
    file(f.profileEnv, 'APP_ENV=personal\nPLUGGY_ITEM_IDS=synthetic-profile-item\n');
    file(f.legacy, 'APP_ENV=demo\nPLUGGY_CLIENT_SECRET=synthetic-legacy-secret\n');
    file(f.adjacent, 'APP_ENV=demo\n');
    file(f.workingEnv, 'APP_ENV=demo\n');
    const selected = resolveConfigurationPath(f.paths);
    expect(selected).toBe(f.profileEnv);
    expect(readConfiguration(selected)).toEqual({ APP_ENV: 'personal', PLUGGY_ITEM_IDS: 'synthetic-profile-item' });
  });

  it('keeps the legacy profile config.env ahead of an executable-adjacent .env', () => {
    const f = fixture();
    file(f.legacy); file(f.adjacent, 'APP_ENV=demo\n'); file(f.workingEnv, 'APP_ENV=demo\n');
    expect(resolveConfigurationPath(f.paths)).toBe(f.legacy);
  });

  it('loads an executable-adjacent .env when the installed profile has no configuration', () => {
    const f = fixture();
    file(f.adjacent); file(f.workingEnv, 'APP_ENV=demo\n');
    expect(resolveConfigurationPath(f.paths)).toBe(f.adjacent);
  });

  it('ignores an unrelated working directory in an installed app and returns the profile .env fallback', () => {
    const f = fixture();
    file(f.workingEnv, 'APP_ENV=unknown\nPLUGGY_ITEM_IDS=synthetic-unrelated-item\n');
    const selected = resolveConfigurationPath(f.paths);
    expect(selected).toBe(f.profileEnv);
    expect(existsSync(selected)).toBe(false);
    expect(readConfiguration(selected)).toEqual({});
  });

  it('uses only the working-directory .env in development without an explicit override', () => {
    const f = fixture();
    file(f.profileEnv, 'APP_ENV=demo\n'); file(f.legacy, 'APP_ENV=demo\n'); file(f.adjacent, 'APP_ENV=demo\n');
    file(f.workingEnv);
    expect(resolveConfigurationPath({ ...f.paths, packaged: false })).toBe(f.workingEnv);
  });

  it('honors an existing absolute explicit file before ordinary locations in both startup modes', () => {
    const f = fixture(), explicit = file(join(f.directory, 'explicit.env'));
    file(f.profileEnv, 'APP_ENV=demo\n'); file(f.legacy, 'APP_ENV=demo\n');
    file(f.adjacent, 'APP_ENV=demo\n'); file(f.workingEnv, 'APP_ENV=demo\n');
    for (const packaged of [true, false]) {
      expect(resolveConfigurationPath({ ...f.paths, packaged, explicitPath: explicit })).toBe(explicit);
    }
  });

  it('treats empty and whitespace-only explicit paths as absent', () => {
    const f = fixture(); file(f.profileEnv);
    for (const explicitPath of ['', ' \t ']) {
      expect(resolveConfigurationPath({ ...f.paths, explicitPath })).toBe(f.profileEnv);
    }
  });

  it('rejects a relative explicit path instead of resolving it against a working directory', () => {
    const f = fixture(); file(f.profileEnv); file(f.workingEnv);
    expect(() => resolveConfigurationPath({ ...f.paths, explicitPath: '.env' })).toThrow(/DESPESAS_CONFIG_FILE/);
  });

  it('rejects a missing absolute explicit file rather than silently selecting another configuration', () => {
    const f = fixture(); file(f.profileEnv);
    expect(() => resolveConfigurationPath({ ...f.paths, explicitPath: join(f.directory, 'missing.env') })).toThrow(/DESPESAS_CONFIG_FILE/);
  });

  it('rejects an explicit directory because configuration must be a regular file', () => {
    const f = fixture(); file(f.profileEnv);
    expect(() => resolveConfigurationPath({ ...f.paths, explicitPath: f.directory })).toThrow(/DESPESAS_CONFIG_FILE/);
  });

  it('fails on a directory at any selected ordinary location instead of falling through', () => {
    for (const location of ['profile', 'legacy', 'adjacent', 'development'] as const) {
      const f = fixture();
      const selected = location === 'profile' ? f.profileEnv : location === 'legacy' ? f.legacy : location === 'adjacent' ? f.adjacent : f.workingEnv;
      mkdirSync(selected);
      if (location === 'profile') file(f.legacy);
      if (location === 'profile' || location === 'legacy') file(f.adjacent);
      if (location === 'development') file(f.profileEnv);
      expect(() => resolveConfigurationPath({ ...f.paths, packaged: location !== 'development' })).toThrow(/configuração/i);
    }
  });

  it('keeps a synthetic profile .env ahead of legacy configuration and ignores external locations', () => {
    const f = fixture(), explicit = file(join(f.directory, 'external.env'), 'APP_ENV=unknown\n');
    file(f.profileEnv); file(f.legacy, 'APP_ENV=demo\n');
    file(f.adjacent, 'APP_ENV=unknown\n'); file(f.workingEnv, 'APP_ENV=unknown\n');
    expect(resolveConfigurationPath({ ...f.paths, syntheticProfile: true, explicitPath: explicit })).toBe(f.profileEnv);
  });

  it('uses a synthetic legacy profile while ignoring even malformed inherited explicit paths', () => {
    const f = fixture(); file(f.legacy); file(f.adjacent, 'APP_ENV=unknown\n'); file(f.workingEnv, 'APP_ENV=unknown\n');
    for (const explicitPath of ['relative.env', join(f.directory, 'missing.env')]) {
      expect(resolveConfigurationPath({ ...f.paths, packaged: false, syntheticProfile: true, explicitPath })).toBe(f.legacy);
    }
  });

  it('does not escape an empty synthetic profile to read executable, working or explicit files', () => {
    const f = fixture(), explicit = file(join(f.directory, 'external.env'));
    file(f.adjacent); file(f.workingEnv);
    const selected = resolveConfigurationPath({ ...f.paths, syntheticProfile: true, explicitPath: explicit });
    expect(selected).toBe(f.profileEnv);
    expect(readConfiguration(selected)).toEqual({});
  });
});
