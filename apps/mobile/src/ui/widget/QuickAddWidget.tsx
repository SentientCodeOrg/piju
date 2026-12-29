/**
 * The "Quick add" Lock Screen widget: a plus that opens `piju://capture`, the
 * link Siri's "Add a task to PiJu" opens — quick add, after draining the share
 * store (`Shell.tsx`). No props, no words: it draws before the app ever runs.
 *
 * ⚠️ THE `'widget'` FUNCTION IS STRINGIFIED (as `TodayWidget.tsx`'s). The app
 * never imports this file, so no stored layout shadows the embedded one
 * (`ios.initialLayout` in app.json) and each native build ships its own.
 */
import { AccessoryWidgetBackground, Image, ZStack } from '@expo/ui/swift-ui';
import { containerBackground, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget } from 'expo-widgets';

const QuickAddWidget = () => {
  'widget';

  return (
    <ZStack modifiers={[containerBackground('#00000000', 'widget'), widgetURL('piju://capture')]}>
      <AccessoryWidgetBackground />
      <Image systemName="plus" size={24} />
    </ZStack>
  );
};

export default createWidget('QuickAdd', QuickAddWidget);
