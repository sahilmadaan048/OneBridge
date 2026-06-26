import { Platform, ToastAndroid, Alert } from 'react-native';

/**
 * Lightweight cross-platform toast. Uses the native Android toast where
 * available and falls back to a non-blocking Alert on iOS/web so the user
 * always gets feedback after triggering a bridge call.
 */
export function showToast(message: string, title = 'OneBridge'): void {
  if (Platform.OS === 'android') {
    ToastAndroid.show(message, ToastAndroid.LONG);
  } else {
    Alert.alert(title, message);
  }
}
