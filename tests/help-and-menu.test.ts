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

describe('menu, theme and help', () => {
  const main = read('src/components/Main.svelte');
  const menu = read('src/components/AccountMenu.svelte');

  it('keeps only account things in the menu', () => {
    const items = main.slice(main.indexOf('let menuItems = $derived(['), main.indexOf('function dayChipLabel'));
    expect(items).not.toMatch(/^\s*\{ label: 'Detect me in the office'/m); // presence is off for now
    expect(items).toContain('characterMenuItems');
    for (const gone of ['Help', 'Keyboard shortcuts', 'Add to calendar', 'Install the app', 'Copy link', 'Share this view']) {
      expect(items).not.toContain(gone);
    }
    expect(menu).not.toMatch(/theme|Admin/);
    expect(menu).toContain('Sign out');
  });

  it('shows Help and the theme switch in the page on both layouts', () => {
    expect(main).toContain('<a class="helplink" href="/help.html">Help</a>');
    expect(main).toContain('class="help-q" href="/help.html"');
    expect(main.match(/<ThemeSwitch \/>/g)?.length).toBe(2);
    expect(main).not.toContain('<a href="/help.html">Help</a>');
    expect(main).toContain('<a href="/admin">Admin</a>');
  });

  it('puts share on the seat sheet and calendar and install in You', () => {
    expect(read('src/components/SeatPanel.svelte')).toContain('onclick={onShare}');
    const you = read('src/components/YouPanel.svelte');
    expect(you).toContain('Add to calendar');
    expect(you).toContain('Install the app');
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
