import { describe, expect, it } from 'vitest';

import { assertStyle, flatten, StyleError, StyleSheet } from '../style';

describe('the guard', () => {
  it('refuses a property React Native does not have, and names it', () => {
    expect(() => StyleSheet.create({ row: { float: 'left' } })).toThrow(StyleError);
    expect(() => StyleSheet.create({ row: { float: 'left' } })).toThrow(/row\.float/);
  });

  it('refuses CSS Grid, which is the commonest reach', () => {
    expect(() => StyleSheet.create({ page: { display: 'grid' } })).toThrow(/no CSS Grid/);
    expect(() => StyleSheet.create({ page: { gridTemplateColumns: '1fr 1fr' } })).toThrow(StyleError);
  });

  it('refuses position: sticky and fixed, and allows absolute', () => {
    expect(() => StyleSheet.create({ bar: { position: 'sticky' } })).toThrow(/relative` and `absolute/);
    expect(() => StyleSheet.create({ bar: { position: 'fixed' } })).toThrow(StyleError);
    expect(() => StyleSheet.create({ bar: { position: 'absolute' } })).not.toThrow();
  });

  it('refuses the shorthands that have component-shaped equivalents', () => {
    expect(() => StyleSheet.create({ card: { boxShadow: '0 1px 2px #000' } })).toThrow(/shadowColor/);
    expect(() => StyleSheet.create({ card: { transition: 'all .2s' } })).toThrow(/Animated/);
  });

  it('lets an ordinary flex style through untouched', () => {
    const styles = StyleSheet.create({
      row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingInline: 12 },
    });

    expect(styles.row).toEqual({
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingInline: 12,
    });
  });

  it('refuses a lineHeight written as a multiplier, which react-native-web would draw in pixels', () => {
    expect(() => assertStyle({ lineHeight: 1.4 }, 'hint')).toThrow(StyleError);
    expect(() => assertStyle({ lineHeight: 1.4 }, 'hint')).toThrow(/1\.4px/);
    expect(() => assertStyle({ lineHeight: 18 })).not.toThrow();
  });

  it('ignores an undefined value rather than refusing the property', () => {
    expect(() => assertStyle({ float: undefined })).not.toThrow();
  });
});

describe('flatten', () => {
  it('merges an array with later winning, as React Native does', () => {
    expect(flatten([{ color: 'red', margin: 1 }, { color: 'blue' }])).toEqual({
      color: 'blue',
      margin: 1,
    });
  });

  it('treats false, null and undefined as members rather than errors', () => {
    expect(flatten([{ a: 1 }, false, null, undefined, { b: 2 }])).toEqual({ a: 1, b: 2 });
  });

  it('flattens nested arrays', () => {
    expect(flatten([{ a: 1 }, [{ b: 2 }, [{ c: 3 }]]])).toEqual({ a: 1, b: 2, c: 3 });
  });

  it('answers an empty object for nothing at all', () => {
    expect(flatten(undefined)).toEqual({});
  });
});
