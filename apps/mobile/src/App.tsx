import React, { useEffect } from 'react';
import { KeyboardAvoidingView, Linking, StatusBar } from 'react-native';
import { captureInstallReferrer, captureInviteUrl } from './services/invite';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LanguageProvider } from './store/lang';
import { AlertProvider } from './store/alerts';
import { AuthProvider } from './store/auth';
import { SettingsProvider } from './store/settings';
import { CartProvider } from './store/cart';
import { TrackingProvider } from './store/tracking';
import { RootNavigator } from './navigation/RootNavigator';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NetworkBanner } from './components/NetworkBanner';
import { NotificationBanner } from './components/NotificationBanner';
import { OrderAlerts } from './components/OrderAlerts';
import { CallOverlay } from './components/CallOverlay';
import { RingSetup } from './components/RingSetup';
import { applyGlobalFont } from './theme/applyFont';

// Before the first render, so nothing paints in the system font and then reflows into Mukta.
applyGlobalFont();

/**
 * Root component — order matters: ErrorBoundary outermost, then providers, then navigation.
 * NavigationContainer is inside RootNavigator (not here) to avoid double-wrapping.
 */
export default function App(): React.JSX.Element {
  // v2 P8c — a friend's invite: from the link the app was opened with, or from Play's install referrer
  useEffect(() => {
    void captureInstallReferrer();
    void Linking.getInitialURL().then((u) => captureInviteUrl(u ?? null)).catch(() => undefined);
    const sub = Linking.addEventListener('url', (e) => void captureInviteUrl(e.url));
    return () => sub.remove();
  }, []);
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        {/* The site's header is the emerald band, and the status bar sits directly on it. Its colour
            is set in android/app/src/main/res/values/styles.xml (RN 0.88 has no backgroundColor prop). */}
        <StatusBar barStyle="light-content" />
        {/* The shop's own settings (prices, COD/UPI, delivery window) wrap everything, because
            the header and the first screen already need them. */}
        {/* Language outermost of the data providers: every screen under it, and the header's
            हिं | EN switch, read their words from here. */}
        <LanguageProvider>
          <SettingsProvider>
            <AuthProvider>
              <CartProvider>
                <TrackingProvider>
                  {/* Order alerts wrap the navigator so the ringing card can appear over any
                      screen — and so the ringtone is owned by one provider that cannot be
                      unmounted by navigation. */}
                  <AlertProvider>
                    <NetworkBanner />
                    <NotificationBanner />
                    {/* under edge-to-edge the window keeps its size, so the page has to make room for the keyboard itself */}
                    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
                      <RootNavigator />
                    </KeyboardAvoidingView>
                    <OrderAlerts />
                    <RingSetup />
                    <CallOverlay />
                  </AlertProvider>
                </TrackingProvider>
              </CartProvider>
            </AuthProvider>
          </SettingsProvider>
        </LanguageProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
