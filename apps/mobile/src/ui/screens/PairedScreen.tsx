/**
 * The moment after a code is scanned, said out loud.
 *
 * ⚠️ PAIRING USED TO CONFIRM ITSELF BY SIMPLY BEING OVER. The camera closed,
 * the shell swapped, and a list of tasks appeared — which is evidence that
 * something worked, and says nothing about WHAT. Every other door into this app
 * ends on a page the reader chose to leave: a browser sign-in hands back with
 * its own "you are signed in", and the email door asks for a code and then
 * tells you it took it. The one door that ends in silence was the one where
 * the reader is holding a phone up to a screen and cannot otherwise tell
 * whether the code was read once, twice or not at all.
 *
 * ⚠️ AND IT NAMES WHAT THIS DEVICE MAY DO, which is not a detail. A phone
 * paired read-only answers 403 to every write for as long as it lives — the
 * pairing form offered exactly that, first, as "the safer of the two", and a
 * real device lost real work to it. Pairing now always grants writing, so this
 * line is a promise the product can keep; the day it stops being true, this is
 * where somebody finds out, rather than three days later in a tray.
 */

import React from 'react';
import { Text, View } from 'react-native';

import { Button } from '../parts';
import { Glyph, ICON } from '../icons';
import { colour, space, text, themed } from '../theme';
import { strings } from '../strings';

export function PairedScreen({ server, onStart }: {
  /** Where this phone is now paired — the product, or a local run. */
  server: string;
  onStart: () => void;
}): React.ReactElement {
  return (
    <View style={styles.screen} testID="paired">
      <View style={styles.middle}>
        <Glyph name="tick" size={ICON.rail} color={colour.forestInk} weight="bold" />
        <Text style={text.display}>{strings.pairedTitle}</Text>
        <Text style={[text.body, styles.centred]}>{strings.pairedBlurb}</Text>
        <Text style={[text.small, styles.centred]} numberOfLines={1}>{server}</Text>
      </View>

      <Button tone="solid" label={strings.pairedStart} onPress={onStart} />
    </View>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper, padding: space.xl, justifyContent: 'space-between' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md },
  centred: { textAlign: 'center' },
}));
