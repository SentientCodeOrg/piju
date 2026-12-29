/** Local-only interactive shared UI probe. Never imported by the product entry. */
import React, { useState } from 'react';
import { registerRootComponent } from 'expo';
import { Platform, ScrollView, Text, View, Pressable } from 'react-native';
import { TokensProvider } from '@piju/ui/tokens';
import { nativePalette } from '@piju/ui/palette';
import { TaskRowContent } from '@piju/ui/components/app/task/TaskRowContent';
import { DetailSectionHeading } from '@piju/ui/components/app/task/DetailSectionHeading';
import { CommentRow } from '@piju/ui/components/app/task/CommentRow';
import { ProfileIdentityFields } from '@piju/ui/components/settings/ProfileIdentityFields';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { profileLabels } from '@piju/ui/profile-labels';

function ParityProbe() {
  const [done, setDone] = useState(false);
  const [opened, setOpened] = useState(0);
  const [longPresses, setLongPresses] = useState(0);
  const [dark, setDark] = useState(false);
  const [locale, setLocale] = useState('it');
  const [name, setName] = useState('Ada Lovelace');
  const [username, setUsername] = useState('ada');
  const tokens = nativePalette(dark ? 'dark' : 'light', 'indigo', Platform.OS);
  const labels = taskRowLabels(locale);
  const profile = profileLabels(locale);
  return <TokensProvider tokens={tokens}><ScrollView style={{ flex: 1, backgroundColor: tokens.paper }} contentContainerStyle={{ padding: 20, paddingTop: 70, gap: 20 }}>
    <Text style={{ color: tokens.ink, fontSize: 22 }}>Shared client UI probe</Text>
    <View style={{ flexDirection: 'row', gap: 20 }}>
      <Pressable onPress={() => setDark(value => !value)}><Text style={{ color: tokens.ink }}>Theme</Text></Pressable>
      <Pressable onPress={() => setLocale(value => value === 'it' ? 'es' : 'it')}><Text style={{ color: tokens.ink }}>Locale: {locale}</Text></Pressable>
    </View>
    <Text testID="probe-state" style={{ color: tokens.ink }}>{`done=${done}; opened=${opened}; held=${longPresses}`}</Text>
    <TaskRowContent task={{ title: 'Review the shared mobile, web and desktop task presentation', kind: 'task', done,
      labels: [{ id: 1, name: 'Design', color: '#687bdc' }], assignee: { name: 'Ada Lovelace', initials: 'AL' },
      due: { text: '21 set', title: '21 settembre 2026', tone: 'overdue' }, board: 'Marketing', workspace: 'PiJu', pending: true }}
      labels={labels} openLabel="Open task" onOpen={() => setOpened(value => value + 1)} onToggle={() => setDone(value => !value)}
      onLongPress={() => setLongPresses(value => value + 1)} />
    <DetailSectionHeading label="Subtasks" count="1/2" />
    <CommentRow author="A very long colleague name that must wrap on a narrow phone" avatar={<Text>AL</Text>} whenLabel="09:30">
      <Text style={{ color: tokens.ink }}>The same comment layout runs on all three clients.</Text>
    </CommentRow>
    <ProfileIdentityFields name={name} username={username} labels={profile.identity} onName={setName} onUsername={setUsername} />
  </ScrollView></TokensProvider>;
}
registerRootComponent(ParityProbe);
