// Minimal react-native stub for integration tests: host components carrying props.
import React from 'react';

export const StyleSheet = {create: (x: any) => x};
export const Platform = {OS: 'ios'};
export const AppState = {
  currentState: 'active',
  addEventListener: () => ({remove() {}}),
};
export const Alert = {alert() {}};
export const Linking = {openURL: async () => {}};

function host(tag: string) {
  return (props: any) => React.createElement(tag, props);
}

export const View = host('View');
export const Text = host('Text');
export const Image = host('Image');
export const ScrollView = host('ScrollView');
export const KeyboardAvoidingView = host('KeyboardAvoidingView');
export const ActivityIndicator = host('ActivityIndicator');

export function Pressable(props: any) {
  return React.createElement('Pressable', props);
}

export function TextInput(props: any) {
  return React.createElement('TextInput', props);
}

export function Modal(props: any) {
  const {visible, children, ...rest} = props;
  return visible ? React.createElement('Modal', rest, children) : null;
}

export function FlatList(props: any) {
  const {data, renderItem, ListHeaderComponent, ListEmptyComponent, ListFooterComponent} = props;
  return React.createElement(
    'FlatList',
    props,
    ListHeaderComponent,
    data && data.length && renderItem ? data.map((d: any, i: number) => renderItem({item: d, index: i})) : null,
    ListEmptyComponent,
    ListFooterComponent,
  );
}
