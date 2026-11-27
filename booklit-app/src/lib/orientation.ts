/**
 * Phones stay upright everywhere except in the reader, where landscape is allowed. Tablets turn freely.
 * Works only in app builds that include the screen-orientation module; older installed apps (and the
 * web, where the browser decides) simply skip it.
 */
import { requireOptionalNativeModule } from 'expo';
import { Dimensions, Platform } from 'react-native';

const available = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoScreenOrientation');
const isPhone = () => {
  const { width, height } = Dimensions.get('screen');
  return Math.min(width, height) < 600;
};

async function mod() {
  return available ? await import('expo-screen-orientation') : null;
}

/** Upright (phones), outside the reader. */
export async function lockPortrait() {
  if (!available || !isPhone()) return;
  const m = await mod();
  await m?.lockAsync(m.OrientationLock.PORTRAIT_UP).catch(() => {});
}

/** Let the phone turn (the reader). */
export async function allowRotation() {
  if (!available) return;
  const m = await mod();
  await m?.unlockAsync().catch(() => {});
}
