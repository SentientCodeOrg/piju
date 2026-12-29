import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GALA } from '@piju/core/view/__tests__/world';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { t } from '../../../../resources/js/lang/store.js';
import { applyLocale, desktopLocale, mirroredLocale, onDesktopLocale } from '../locale';
import { richWords } from '../rich/ProseHtml';
import { DesktopWork } from '../screens/DesktopWork';
import { localDb, TODAY } from '../views/__tests__/fixture';

/** B2 of `dev-docs/2026-09-24-desktop-settings-and-language.md`: the account's locale, loaded at runtime. */
afterEach(async () => { cleanup(); await applyLocale('en'); });

/** The chrome, Mine (a generated table's row labels) and the drawer, in whatever locale is loaded. */
async function drawWork(mine: string, markComplete: string, where: string) {
  const db = await localDb();
  render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
  fireEvent.click(screen.getByRole('button', { name: mine }));
  await waitFor(() => { if (!document.querySelector('[data-task-row][data-task-id="6"]')) throw new Error('rows not drawn'); });
  expect(screen.getAllByLabelText(markComplete).length).toBeGreaterThan(0);
  const row = document.querySelector<HTMLElement>(`[data-task-row][data-tenant-id="${GALA}"][data-task-id="6"]`)!;
  fireEvent.keyDown(row, { key: 'Enter' });
  expect(await screen.findByRole('button', { name: where })).toBeTruthy();
}

describe('the desktop locale', () => {
  it('notifies direction subscribers after the resolved catalog and document update', async () => {
    const heard: string[] = [];
    const stop = onDesktopLocale(() => heard.push(`${desktopLocale()}:${document.documentElement.dir}`));
    await applyLocale('it');
    await applyLocale('ar');
    stop();
    await applyLocale('fr');
    expect(heard).toEqual(['it:ltr', 'en:ltr']);
  });

  it('resets stale direction when an unavailable RTL catalog falls back to English', async () => {
    document.documentElement.dir = 'rtl';
    expect(await applyLocale('ar')).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('draws the chrome, Mine and the drawer in Italian, then in English again after a switch back', async () => {
    expect(await applyLocale('it')).toBe('it');
    expect(desktopLocale()).toBe('it');
    expect(document.documentElement.lang).toBe('it');
    await drawWork('I miei task', 'Segna come completato', 'Dove mostrarlo');
    expect(screen.queryByRole('button', { name: 'My tasks' })).toBeNull();
    cleanup();

    await applyLocale('en');
    await drawWork('My tasks', 'Mark complete', 'Where to show this');
  });

  it.each([
    ['fr', 'Mes tâches', 'Enregistrer'],
    ['de', 'Meine Aufgaben', 'Speichern'],
    ['pl', 'Moje zadania', 'Zapisz'],
    ['ro', 'Sarcinile mele', 'Salvează'],
    ['nl', 'Mijn taken', 'Opslaan'],
    ['da', 'Mine opgaver', 'Gem'],
    ['el', 'Οι εργασίες μου', 'Αποθήκευση'],
    ['bg', 'Моите задачи', 'Запази'],
    ['sv', 'Mina uppgifter', 'Spara'],
    ['nb', 'Mine oppgaver', 'Lagre'],
    ['fi', 'Omat tehtävät', 'Tallenna'],
    ['cs', 'Moje úkoly', 'Uložit'],
    ['sk', 'Moje úlohy', 'Uložiť'],
    ['hu', 'Saját feladatok', 'Mentés'],
    ['uk', 'Мої завдання', 'Зберегти'],
    ['tr', 'Görevlerim', 'Kaydet'],
    ['id', 'Tugas saya', 'Simpan'],
    ['ja', '自分のタスク', '保存'],
    ['ko', '내 작업', '저장'],
    ['zh-Hans', '我的任务', '保存'],
    ['pt-BR', 'Minhas tarefas', 'Salvar'],
    ['pt-PT', 'As minhas tarefas', 'Guardar'],
  ])('loads %s in the shell and shared labels', async (tag, mine, save) => {
    expect(await applyLocale(tag)).toBe(tag);
    expect(desktopLocale()).toBe(tag);
    expect(document.documentElement.lang).toBe(tag);
    expect(document.documentElement.dir).toBe('ltr');
    expect(mirroredLocale()).toBe(tag);
    expect(t('mobile_my_tasks')).toBe(mine);
    expect(richEditorChrome[tag].mentionUnknown).not.toBe(richEditorChrome.en.mentionUnknown);
    expect(t('desktop_settings_save')).toBe(save);
  });

  it('reads anything it does not ship as English, and mirrors what it loaded for the other windows', async () => {
    await applyLocale('it');
    expect(mirroredLocale()).toBe('it');
    expect(await applyLocale('hr')).toBe('en');
    expect(desktopLocale()).toBe('en');
    expect(t('mobile_my_tasks')).toBe('My tasks');
    expect(mirroredLocale()).toBe('en');
  });

  it('applies overlapping switches in the order they were asked', async () => {
    const first = applyLocale('it');
    const second = applyLocale('es');
    const third = applyLocale('en');
    await Promise.all([first, second, third]);
    expect(desktopLocale()).toBe('en');
    expect(t('mobile_my_tasks')).toBe('My tasks');
  });

  it("ProseHtml's words follow the loaded locale rather than the one at import", async () => {
    expect(richWords().mentionUnknown).toBe(richEditorChrome.en.mentionUnknown);
    await applyLocale('it');
    expect(richWords().mentionUnknown).toBe(richEditorChrome.it.mentionUnknown);
    expect(richWords().mentionUnknown).not.toBe(richEditorChrome.en.mentionUnknown);
  });
});
