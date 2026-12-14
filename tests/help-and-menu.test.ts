import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const read = (file: string): string => readFileSync(join(root, file), 'utf8');

describe('static help page', () => {
  const html = read('public/help.html');

  it('is small, plain HTML and runs no script', () => {
    expect(statSync(join(root, 'public/help.html')).size).toBeLessThanOrEqual(8 * 1024);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });

  it('covers the tasks people ask about and links back', () => {
    for (const id of ['today', 'week', 'cancel', 'away', 'who', 'views', 'board', 'character', 'install', 'code', 'faq']) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/?intro=1"');
  });

  it('uses the same words as the app', () => {
    expect(html).toContain('Every day this week');
    expect(html).toContain("I'm away");
    expect(html).not.toMatch(/releas|fighter|repo/i);
  });

  it('is not caught by the service worker page cache', () => {
    expect(read('public/sw.js')).toContain("url.pathname === '/help.html'");
  });
});

describe('menu', () => {
  const main = read('src/components/Main.svelte');
  const menu = read('src/components/AccountMenu.svelte');

  it('has a Help item for everybody and the footer links it', () => {
    expect(main).toMatch(/label: 'Help', run: \(\) => window\.location\.assign\('\/help\.html'\)/);
    expect(main).toContain('<a href="/help.html">Help</a>');
  });

  it('drops Admin on the phone menu only', () => {
    expect(menu).toContain('{#if admin}<a class="mi" role="menuitem" href="/admin">Admin</a>{/if}');
    expect(main).toMatch(/showName=\{false\} admin=\{false\}/);
    expect(main).toMatch(/<AccountMenu name=\{session\.person\.name\} items=/);
  });
});

describe('intro is lazy', () => {
  it('is imported on demand and nowhere else', () => {
    const main = read('src/components/Main.svelte');
    expect(main).toContain("import('./Intro.svelte')");
    expect(main).not.toMatch(/^\s*import Intro/m);
  });
});

describe('character editor', () => {
  it('keeps developer counters behind ?dev=1', () => {
    const editor = read('src/components/character/CharacterEditor.svelte');
    expect(editor).toContain('{#if dev}{state.validation.bytes}');
    expect(editor).toContain('{#if dev}<button type="button" class="ui-link" onclick={() => (copyOpen = true)}>Copy as repo file');
    expect(read('src/components/character/CharacterPreview.svelte')).toContain('{#if dev}');
  });
});

describe('sign-in', () => {
  it('uses plain words and keeps the flavour line', () => {
    const select = read('src/components/fighter/FighterSelect.svelte');
    expect(select).toContain('<h1>Who are you?</h1>');
    expect(select).toContain('Choose your fighter</p>');
    expect(select).toContain('href="/help.html"');
    expect(read('src/components/Join.svelte')).toContain("'Continue'");
  });
});
