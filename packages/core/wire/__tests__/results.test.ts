import { describe, expect, it } from 'vitest';

import { isError, isOk, isSkipped, needsTheReader, readBatch, unrun } from '../results';
import type { CommandError } from '../types';
import { recorded } from './fixtures';

describe('readBatch, against recorded answers', () => {
  it('reads a batch where everything applied', () => {
    const outcome = readBatch(recorded.commandsApplied);

    expect(outcome.verdict).toBe('applied');
    expect(outcome.results).toHaveLength(2);
    expect(outcome.results.every(isOk)).toBe(true);
    expect(outcome.refusal).toBeUndefined();
    expect(outcome.replayed).toBe(false);
  });

  it('reads a home.arrange batch', () => {
    const outcome = readBatch(recorded.commandsArrangeHome);

    expect(outcome.verdict).toBe('applied');
    expect(outcome.results).toHaveLength(1);
    expect(outcome.results[0]).toMatchObject({ type: 'home.arrange', status: 'ok' });
  });

  it('reads the focus.preferences and task.log_time answers', () => {
    const prefs = readBatch(recorded.commandsFocusPreferences);

    expect(prefs.verdict).toBe('applied');
    expect(prefs.results[0]).toMatchObject({
      type: 'focus.preferences', status: 'ok',
      data: { preferences: { focus_minutes: 45, break_minutes: 10, log_time: true, chosen: true } },
    });

    const logged = readBatch(recorded.commandsLogTime);

    expect(logged.verdict).toBe('applied');
    expect(logged.results[0]).toMatchObject({ type: 'task.log_time', status: 'ok', data: { entry_id: 1, total_minutes: 25 } });
  });

  /**
   * ⚠️ THE ECHO IS HOW A CREATE LEARNS ITS ID, and the second command in this
   * batch names the first by its temp id — which is the pair that could not be
   * expressed at all before the server learnt to bind one.
   */
  it('maps a temp id to the id the server minted', () => {
    const outcome = readBatch(recorded.commandsCreate);

    expect(outcome.verdict).toBe('applied');
    expect(outcome.minted.get('draft-a')).toBe(4);
    expect(outcome.minted.size).toBe(1);

    // The complete queued behind it carried no temp_id of its own, and an
    // absent key means "minted nothing" rather than a missing field.
    const second = outcome.results[1];
    expect(isOk(second) && second.temp_id).toBeUndefined();
  });

  it('reads a refusal and says where the batch stopped', () => {
    const outcome = readBatch(recorded.commandsRefused);

    expect(outcome.verdict).toBe('refused');
    expect(outcome.refusal?.error.code).toBe('not_found');
    expect(outcome.refusal?.error.http_status).toBe(404);
    expect(outcome.results.filter(isError)).toHaveLength(1);
  });

  /**
   * ⚠️ THE UNREACHED COMMANDS ARE THE SERVER'S OWN `skipped` ENTRIES. Found by
   * recording a real refusal rather than by reading the controller — the shape
   * was in neither this client's types nor the server's contract test until the
   * fixture showed it.
   */
  it('reports the commands the batch never reached', () => {
    const outcome = readBatch(recorded.commandsRefused);
    const untouched = unrun(outcome);

    expect(untouched).toHaveLength(1);
    expect(untouched[0].id).toBe('c2');
    expect(untouched[0].status).toBe('skipped');
    expect(untouched.every(isSkipped)).toBe(true);
  });

  it('has nothing unrun when every command applied', () => {
    expect(unrun(readBatch(recorded.commandsApplied))).toEqual([]);
  });

  /**
   * ⚠️ A REPLAY IS STILL AN ANSWER, AND THE HEADER IS HOW YOU KNOW. The body is
   * the first attempt's, verbatim — which is exactly right, because that body
   * already recorded which commands applied.
   */
  it('knows an answer it did not cause', () => {
    const outcome = readBatch(recorded.commandsReplayed);

    expect(outcome.replayed).toBe(true);
    expect(outcome.verdict).toBe('applied');
  });
});

describe('readBatch, on the answers no fixture can be recorded for', () => {
  /**
   * ⚠️ 200, `success: true`, AND NO RESULTS. Read as an error, the queue
   * retries a write that has already applied; read as a success, the client
   * silently loses the record of which commands landed. It is neither: it is
   * "go and look".
   */
  it('reads an unretained replay as re-query', () => {
    const outcome = readBatch({
      status: 200,
      headers: { 'X-Idempotent-Replay': '1' },
      body: { success: true, replay_body_unavailable: true },
    });

    expect(outcome.verdict).toBe('requery');
    expect(outcome.results).toEqual([]);
    expect(outcome.replayed).toBe(true);
  });

  /**
   * ⚠️ 425 IS "ANOTHER TAB IS DOING THIS RIGHT NOW". A client that treats it as
   * a refusal drops a write that is at this moment succeeding, and tells the
   * reader it failed.
   */
  it('reads 425 as retry, not as refused', () => {
    const outcome = readBatch({
      status: 425,
      headers: {},
      body: { success: false, error: 'in flight' },
    });

    expect(outcome.verdict).toBe('retry');
    expect(outcome.status).toBe(425);
  });

  it('reads a 5xx as retry', () => {
    expect(readBatch({ status: 503, headers: {}, body: null }).verdict).toBe('retry');
  });

  it('refuses to guess at an envelope the server rejected', () => {
    expect(() =>
      readBatch({ status: 409, headers: {}, body: { success: false, error: 'key reused' } })
    ).toThrow(/409/);
  });
});

describe('needsTheReader', () => {
  const conflict = (status: number): CommandError => ({
    id: 'c1',
    type: 'task.update',
    status: 'error',
    error: { code: 'conflict', message: 'moved', http_status: status },
  });

  it('is a 409 and nothing else', () => {
    expect(needsTheReader(conflict(409))).toBe(true);
    expect(needsTheReader(conflict(404))).toBe(false);
    expect(needsTheReader(conflict(422))).toBe(false);
  });
});
