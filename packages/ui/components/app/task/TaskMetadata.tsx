import React, { useState } from 'react';
import { Pressable, Text, View, type StyleProp } from '../../../index';
import { useTokens } from '../../../tokens';
interface Item { label: string; icon?: React.ReactNode; onPress?: () => void }
interface Props { items: readonly Item[]; testID?: string; style?: StyleProp; textStyle?: StyleProp; iconStyle?: StyleProp }
/** Context remains readable when navigation is unavailable. */
export function TaskMetadata(props: Props) {
  if (props.items.length === 1 && props.items[0].onPress) return <MetadataValue item={props.items[0]} {...props} />;
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} testID={props.testID}>
    {props.items.map((item, index) => <MetadataValue key={index} item={item} {...props} testID={undefined} />)}
  </View>;
}
function MetadataValue({ item, testID, style, textStyle, iconStyle }: Props & { item: Item }) {
  const tokens = useTokens();
  const [hovered, setHovered] = useState(false);
  const text = { fontFamily: tokens['font-sans'], fontSize: 12.48, lineHeight: 18.72, color: tokens.muted };
  if (!item.onPress) return <Text style={[text, textStyle]}>{item.label}</Text>;
  return <Pressable role="link" onPress={item.onPress} accessibilityLabel={item.label} testID={testID}
    onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
    style={[{ flexDirection: 'row', gap: 4 }, style]}>
    {item.icon ? <Text aria-hidden style={[text, iconStyle, hovered && { color: tokens.accent }]}>{item.icon}</Text> : null}
    <Text numberOfLines={1} style={[text, textStyle, hovered && { color: tokens.accent }]}>{item.label}</Text>
  </Pressable>;
}
