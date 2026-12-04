import React from 'react';
import {Pressable, Text, View} from 'react-native';

export const f = {};

export function ActionButton({title, disabled, onPress, secondary}: any) {
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={disabled} onPress={onPress}>
        <Text>{title}</Text>
      </Pressable>
    </View>
  );
}
