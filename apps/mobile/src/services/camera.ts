import { PermissionsAndroid, Platform } from 'react-native';

/** Asked only at the moment he taps the camera button. */
export async function mayUseCamera(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA)) === PermissionsAndroid.RESULTS.GRANTED;
}
