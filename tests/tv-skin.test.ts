import { describe, expect, it } from 'vitest';
import { LOOKS_DEFAULTS, LOOKS_INDEX } from '../worker/looks-data';
import { PI_SPRITES } from '../worker/tv-pi';
import { SkinBook, colorPairs, type PiLooks } from '../worker/tv-skin';
import { bakeHash } from '../src/lib/tvbake/geometry';
import type { Look } from '../src/lib/characters/types';

const DEFAULTS = LOOKS_DEFAULTS;

/** A saved look: a repo look with another id, name and some edits. */
function saved(base: string, id: string, name: string, edit: (look: Look) => void = () => undefined): Look {
  const look = structuredClone(DEFAULTS[base]) as Look;
  look.id = id;
  look.name = name;
  edit(look);
  return look;
}

function looksWith(...overrides: Look[]): PiLooks {
  const effective: Record<string, Look> = { ...DEFAULTS };
  for (const look of overrides) effective[look.id] = look;
  return { effective, defaults: DEFAULTS, index: LOOKS_INDEX };
}

function book(...overrides: Look[]): SkinBook {
  return new SkinBook(looksWith(...overrides), PI_SPRITES);
}

const pair = (skin: { c: Array<readonly unknown[]> }, from: string) => skin.c.find((entry) => entry[0] === from);

describe('what the office screen draws for a person', () => {
  it('draws the pre-rendered look as it is for a person with no saved look', () => {
    const b = book();
    expect(b.resolve('Lorenzo', false)).toEqual({ sprite: 'lorenzo', skin: null, bake: null });
    expect(b.resolve('  Francesco ', false)).toEqual({ sprite: 'francesco', skin: null, bake: null });
    expect(b.resolve('ELIA', false)).toEqual({ sprite: 'elia', skin: null, bake: null });
    expect(Object.keys(b.skins)).toEqual([]);
  });

  it('still maps the old nickname onto Francesco (compatibility with stored names)', () => {
    expect(book().resolve('Ciz', false)).toEqual({ sprite: 'francesco', skin: null, bake: null });
  });

  it('draws the guest art for a guest and for a name with no look at all', () => {
    const b = book();
    expect(b.resolve('Lorenzo', true)).toEqual({ sprite: 'guest', skin: null, bake: null });
    expect(b.resolve('Zoe', false)).toEqual({ sprite: 'guest', skin: null, bake: null });
    expect(b.resolve('', false)).toEqual({ sprite: 'guest', skin: null, bake: null });
    // The visitors have art only as walkers, never for a seat.
    expect(b.resolve('De Sensi', false)).toEqual({ sprite: 'guest', skin: null, bake: null });
  });

  it('draws a new person who kept the starting suit look as the guest art (it is the same look)', () => {
    // A person who is not in the repo list (Leyla) has the default-new look saved as their own on sign-up.
    const leyla = saved('default-new', 'leyla', 'Leyla');
    expect(book(leyla).resolve('Leyla', false)).toEqual({ sprite: 'guest', skin: null, bake: null });
  });

  it('names the bake hash of a look the art does not have, and none for a look the art is', () => {
    // Parts the art lacks (a crop top, a bob, cat ears): no repaint can draw them, a baked sprite can.
    const francesco = saved('default-new', 'francesco', 'Francesco', (look) => {
      look.wear.top = { id: 'crop' };
      look.wear.hair = { id: 'bob', colors: { main: '#e8e6de' } };
      look.wear.headband = { id: 'fun-cat-ears' };
    });
    const found = book(francesco).resolve('Francesco', false);
    expect(found.bake).toBe(bakeHash(francesco));
    // The hash follows the look, not the name: a person who changes nothing keeps it.
    expect(bakeHash(saved('default-new', 'zed', 'Zed', (look) => Object.assign(look, structuredClone(francesco), { id: 'zed', name: 'Zed' })))).toBe(
      bakeHash(francesco)
    );
    // Guests, names with no look, visitors and looks the art already is have none.
    const b = book(francesco);
    expect(b.resolve('Francesco', true).bake).toBeNull();
    expect(b.resolve('Nobody', false).bake).toBeNull();
    expect(b.resolve('De Sensi', false).bake).toBeNull();
    expect(b.resolve('Lorenzo', false).bake).toBeNull();
  });

  it('repaints a new person who changed their colours, from the closest look', () => {
    const leyla = saved('default-new', 'leyla', 'Leyla', (look) => {
      look.body.skin = '#7a4a30';
      look.wear.hair!.colors = { main: '#d9a521' };
      look.wear.outer!.colors = { ...look.wear.outer!.colors, main: '#7a1f2b' };
    });
    const b = book(leyla);
    const found = b.resolve('Leyla', false);
    expect(found.sprite).toBe('guest');
    expect(found.skin).toMatch(/^guest~[0-9a-f]{10}$/);
    const skin = b.skins[found.skin!];
    expect(skin.t).toBe('guest');
    expect(pair(skin, '#c98a5c')).toEqual(['#c98a5c', '#7a4a30']);
    expect(pair(skin, '#2e1d14')).toEqual(['#2e1d14', '#d9a521']);
    expect(pair(skin, '#1f2c4c')).toEqual(['#1f2c4c', '#7a1f2b']);
    // Colours that stayed are listed as kept, so the repaint does not touch their pixels.
    expect(pair(skin, '#f3f1ea')).toEqual(['#f3f1ea', '#f3f1ea']);
  });

  it('draws Francesco with his saved look: a look of his own under his name', () => {
    // Francesco has no alias in the repo: signing in saved the starting look under the slug `francesco`.
    const francesco = saved('default-new', 'francesco', 'Francesco', (look) => {
      look.wear.hair!.colors = { main: '#c9a227' };
    });
    const b = book(francesco);
    const found = b.resolve('Francesco', false);
    expect(found.sprite).toBe('guest');
    expect(found.skin).not.toBeNull();
    expect(pair(b.skins[found.skin!], '#2e1d14')).toEqual(['#2e1d14', '#c9a227']);
  });

  it('draws Francesco with a saved look of the roster slug francesco', () => {
    const francesco = saved('francesco', 'francesco', 'Francesco', (look) => {
      look.aliases = ['francesco'];
      look.wear.top!.colors = { ...look.wear.top!.colors, main: '#d04040' };
    });
    const b = book(francesco);
    const found = b.resolve('Francesco', false);
    // The closest look is his own (same parts), with the shirt repainted.
    expect(found.sprite).toBe('francesco');
    expect(pair(b.skins[found.skin!], '#dcdbd3')).toEqual(['#dcdbd3', '#d04040']);
    // And nobody else gets it.
    expect(b.resolve('Lorenzo', false)).toEqual({ sprite: 'lorenzo', skin: null, bake: null });
  });

  it('draws the pre-rendered look when a saved look renders the same as it', () => {
    const same = saved('lorenzo', 'lorenzo', 'Lorenzo');
    expect(book(same).resolve('Lorenzo', false)).toEqual({ sprite: 'lorenzo', skin: null, bake: null });
  });

  it('picks the closest pre-rendered look by parts, not by name', () => {
    // A new person who wears Lorenzo's parts in other colours is drawn from Lorenzo's art.
    const twin = saved('lorenzo', 'ada', 'Ada', (look) => {
      look.wear.hair!.colors = { ...look.wear.hair!.colors, main: '#c9a227' };
    });
    expect(book(twin).resolve('Ada', false).sprite).toBe('lorenzo');
  });

  it('follows a look change: another colour gives another skin, an unchanged look gives the same one', () => {
    const red = saved('default-new', 'leyla', 'Leyla', (look) => {
      look.wear.hair!.colors = { main: '#aa2222' };
    });
    const blue = saved('default-new', 'leyla', 'Leyla', (look) => {
      look.wear.hair!.colors = { main: '#2222aa' };
    });
    const idRed = book(red).resolve('Leyla', false).skin;
    const idRedAgain = book(red).resolve('Leyla', false).skin;
    const idBlue = book(blue).resolve('Leyla', false).skin;
    expect(idRed).toBe(idRedAgain);
    expect(idBlue).not.toBe(idRed);
    // Back to the starting look: no skin at all.
    expect(book(saved('default-new', 'leyla', 'Leyla')).resolve('Leyla', false).skin).toBeNull();
  });

  it('gives two people with the same look the same skin id, and lists it once', () => {
    const edit = (look: Look) => {
      look.wear.hair!.colors = { main: '#aa2222' };
    };
    const b = book(saved('default-new', 'ada', 'Ada', edit), saved('default-new', 'bea', 'Bea', edit));
    expect(b.resolve('Ada', false).skin).toBe(b.resolve('Bea', false).skin);
    expect(Object.keys(b.skins)).toHaveLength(1);
  });

  it('reads the colours a saved look leaves out from the part defaults', () => {
    const bare = saved('default-new', 'leyla', 'Leyla', (look) => {
      look.wear.hair = { id: look.wear.hair!.id }; // no colours: the part's own
    });
    const found = book(bare).resolve('Leyla', false);
    // The default hair colour of that part is not the suit look's brown: the repaint says so.
    expect(found.skin).not.toBeNull();
  });
});

describe('colour pairs', () => {
  it('maps the skin, the worn colours and the mug, and keeps the rest', () => {
    const to = saved('default-new', 'x', 'X', (look) => {
      look.body.skin = '#7a4a30';
      look.mug = { color: '#aa2222' };
    });
    const pairs = colorPairs(DEFAULTS['default-new'], to, LOOKS_INDEX);
    expect(pairs).toContainEqual(['#c98a5c', '#7a4a30']);
    expect(pairs).toContainEqual(['#d9b13b', '#aa2222']);
    expect(pairs).toContainEqual(['#14110f', '#14110f']);
  });

  it('lets the larger area win when two parts share one colour (jacket and trousers of the suit)', () => {
    // Both are #1f2c4c in the suit look. The jacket is first in the order, so a change of the trousers alone is
    // not drawn (it would repaint the jacket too) and a change of the jacket is.
    const trousers = saved('default-new', 'x', 'X', (look) => {
      look.wear.bottom!.colors = { main: '#34343a' };
    });
    expect(colorPairs(DEFAULTS['default-new'], trousers, LOOKS_INDEX)).toContainEqual(['#1f2c4c', '#1f2c4c']);
    const jacket = saved('default-new', 'x', 'X', (look) => {
      look.wear.outer!.colors = { ...look.wear.outer!.colors, main: '#7a1f2b' };
    });
    expect(colorPairs(DEFAULTS['default-new'], jacket, LOOKS_INDEX)).toContainEqual(['#1f2c4c', '#7a1f2b']);
  });

  it('ignores the colours of a part the pre-rendered look does not wear in that slot', () => {
    const hatted = saved('default-new', 'x', 'X', (look) => {
      look.wear.hair = { id: 'short-dark', colors: { main: '#ff0000' } };
    });
    const pairs = colorPairs(DEFAULTS['default-new'], hatted, LOOKS_INDEX);
    // Another hair style: its colour is not applied to the slick-back hair of the art.
    expect(pairs).toContainEqual(['#2e1d14', '#2e1d14']);
    expect(pairs.some((entry) => entry[1] === '#ff0000')).toBe(false);
  });

  it('makes the face colours exact pairs, except when a worn colour is the same hex', () => {
    const to = saved('default-new', 'x', 'X', (look) => {
      look.face.eyes.color = '#2a5a9a';
    });
    const pairs = colorPairs(DEFAULTS['default-new'], to, LOOKS_INDEX);
    expect(pairs).toContainEqual(['#1a1512', '#2a5a9a', 1]);
    // Andrea's brows are the colour of his hair: they follow the hair, no exact pair of their own.
    const andrea = DEFAULTS.andrea;
    expect(andrea.face.brows.color).toBe(andrea.wear.hair!.colors!.main);
    const same = colorPairs(andrea, andrea, LOOKS_INDEX);
    expect(same.filter((entry) => entry[0] === andrea.face.brows.color && entry[2] === 1)).toEqual([]);
  });

  it('keeps the payload small: a skin is a few hundred bytes', () => {
    const to = saved('default-new', 'x', 'X', (look) => {
      look.body.skin = '#7a4a30';
      look.wear.hair!.colors = { main: '#d9a521' };
    });
    expect(JSON.stringify(colorPairs(DEFAULTS['default-new'], to, LOOKS_INDEX)).length).toBeLessThan(600);
  });
});
