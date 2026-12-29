import React from 'react';
import { Text, TextInput, type TextInputProps, type StyleProp } from '../../../index';
import { useTokens } from '../../../tokens';

function useTitleStyle() {
  const tokens = useTokens();
  return { fontFamily: tokens['font-sans'], fontSize: 18.4, lineHeight: 23.92, fontWeight: 800, letterSpacing: -0.276, color: tokens.ink };
}
export function TaskTitle({ title, testID, style }: { title: string; testID?: string; style?: StyleProp }) {
  return <Text role="heading" testID={testID} style={[useTitleStyle(), style]}>{title}</Text>;
}
/** The native host may supply its controlled input; web keeps its paste/ref contract. */
export const TaskTitleInput = React.forwardRef<React.ComponentRef<typeof TextInput>, TextInputProps & { input?: React.ElementType; value?: string }>(function TaskTitleInput({ input: Input = TextInput, style, ...props }, ref) {
  return <Input ref={ref} multiline {...props} style={[useTitleStyle(), style]} />;
});
