import { describe, expect, it } from 'vitest';
import { homeLabels } from '../home-labels';

describe('homeLabels, the day sheet words', () => {
  const en = homeLabels('en');

  it('says the headline in one whole sentence per shape', () => {
    expect(en.headline(6, 2)).toBe('6 late and 2 due today.');
    expect(en.headline(1, 4)).toBe('1 late and 4 due today.');
    expect(en.headline(3, 0)).toBe('3 late.');
    expect(en.headline(0, 2)).toBe('2 due today.');
    expect(en.headline(0, 0)).toBe('Clear for today');
  });

  it('picks the late half of the pair on the late count alone', () => {
    const es = homeLabels('es');

    expect(es.headline(1, 3)).toBe('1 atrasada y 3 para hoy.');
    expect(es.headline(6, 1)).toBe('6 atrasadas y 1 para hoy.');
  });

  it('keeps Polish, Romanian, Czech, Slovak and Ukrainian number-neutral', () => {
    for (const locale of ['pl', 'ro', 'cs', 'sk', 'uk']) {
      const labels = homeLabels(locale);

      for (const [read, say] of [['headline', (n: number) => labels.headline(n, 7)], ['late title', labels.lateTitle], ['more', labels.dayMore]] as const) {
        const shapes = new Set([1, 2, 5, 21, 22].map((count) => say(count).replace(String(count), '#')));

        expect(shapes.size, `${locale} ${read}`).toBe(1);
      }
    }
  });

  it('counts the late bar and the day cells, and names the oldest date', () => {
    expect(en.lateTitle(1)).toBe('1 task is late');
    expect(en.lateTitle(7)).toBe('7 tasks are late');
    expect(en.lateOldest('Mon 3 Aug')).toBe('Oldest from Mon 3 Aug');
    expect(en.dayMore(2)).toBe('2 more');
  });

  it('reads the shared words, and a key a locale lacks answers as itself', () => {
    expect([en.lateShow, en.lateHide, en.comingUp, en.dayNone, en.pullOne]).toEqual(['Show', 'Hide', 'Coming up', 'Nothing due', 'Pull one into today']);
    expect([en.newForYou, en.forYou, en.yourSpaces, en.planMyDay, en.weekView]).toEqual(['New for you', 'For you', 'Your spaces', 'Plan my day', 'This week']);
    expect(homeLabels('zz').comingUp).toBe('home_coming_up');
  });
});
