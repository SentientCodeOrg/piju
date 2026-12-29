import { describe, expect, it } from 'vitest';
import { appearance, chooseAppearance } from '../appearance';
import type { Transport, WireRequest, WireResponse } from '../types';

function answering(response: WireResponse) {
  const asked: WireRequest[] = [];

  const transport: Transport = async (request) => {
    asked.push(request);

    return response;
  };

  return { transport, asked };
}

const body = (over: Record<string, unknown> = {}): WireResponse => ({
  status: 200,
  headers: {},
  body: { success: true, appearance: { theme: 'dark', accent: 'amber', themes: ['light', 'dark'], accents: ['amber'], ...over } },
});

describe('appearance', () => {
  it('reads the server\'s own high_contrast', async () => {
    const { transport } = answering(body({ high_contrast: true }));

    expect((await appearance(transport)).highContrast).toBe(true);
  });

  // ⚠️ A SERVER BEFORE 67e41748 SENDS NO SUCH FIELD — that must read as off,
  // not throw, since every other answer here is otherwise complete.
  it('tolerates a server with no high_contrast field', async () => {
    const { transport } = answering(body());

    expect((await appearance(transport)).highContrast).toBe(false);
  });

  it('sends high_contrast on a PATCH that names it', async () => {
    const { transport, asked } = answering(body({ high_contrast: true }));

    await chooseAppearance(transport, { high_contrast: true });

    expect(asked[0].body).toEqual({ high_contrast: true });
  });

  it('reads the server\'s own density, mute_colours, reduce_motion and text_size', async () => {
    const { transport } = answering(body({
      density: 'compact', mute_colours: true, reduce_motion: true, text_size: 'large',
      densities: ['comfortable', 'compact'], text_sizes: ['small', 'default', 'large', 'larger'],
    }));

    const answer = await appearance(transport);

    expect(answer.density).toBe('compact');
    expect(answer.muteColours).toBe(true);
    expect(answer.reduceMotion).toBe(true);
    expect(answer.textSize).toBe('large');
    expect(answer.densities).toEqual(['comfortable', 'compact']);
    expect(answer.textSizes).toEqual(['small', 'default', 'large', 'larger']);
  });

  // ⚠️ A SERVER BEFORE bc63a4e9 SENDS NONE OF THESE FOUR — `highContrast`'s own reason.
  it('tolerates a server with none of the four newer fields', async () => {
    const { transport } = answering(body());

    const answer = await appearance(transport);

    expect(answer.density).toBe('comfortable');
    expect(answer.muteColours).toBe(false);
    expect(answer.reduceMotion).toBe(false);
    expect(answer.textSize).toBe('default');
  });

  it('sends any of the four alone on a PATCH', async () => {
    const { transport, asked } = answering(body({ density: 'compact' }));

    await chooseAppearance(transport, { density: 'compact' });

    expect(asked[0].body).toEqual({ density: 'compact' });
  });

  it('reads the server\'s own pure_black', async () => {
    const { transport } = answering(body({ pure_black: true }));

    expect((await appearance(transport)).pureBlack).toBe(true);
  });

  // ⚠️ A SERVER BEFORE f24f8430 SENDS NO SUCH FIELD — that must read as off.
  it('tolerates a server with no pure_black field', async () => {
    const { transport } = answering(body());

    expect((await appearance(transport)).pureBlack).toBe(false);
  });

  it('sends pure_black alone on a PATCH', async () => {
    const { transport, asked } = answering(body({ pure_black: true }));

    await chooseAppearance(transport, { pure_black: true });

    expect(asked[0].body).toEqual({ pure_black: true });
  });

  // ⚠️ A SERVER BEFORE b517ae34 SENDS NO `postit_colour`: its own default, yellow.
  it('reads the reader\'s default post-it colour, yellow when the server says none, and sends it alone', async () => {
    expect((await appearance(answering(body({ postit_colour: 'lilac' })).transport)).postitColour).toBe('lilac');
    expect((await appearance(answering(body()).transport)).postitColour).toBe('yellow');
    const { transport, asked } = answering(body({ postit_colour: 'blue' }));
    await chooseAppearance(transport, { postit_colour: 'blue' });
    expect(asked[0].body).toEqual({ postit_colour: 'blue' });
  });
});
