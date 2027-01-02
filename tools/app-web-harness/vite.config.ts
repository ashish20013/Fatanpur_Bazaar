import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const m = (f: string): string => resolve(__dirname, 'mocks', f);
const appModules = resolve(__dirname, '../../apps/mobile/node_modules');

// The app's real source, rendered with react-native-web. Native-only modules are swapped for small
// browser stand-ins (mocks/). Everything else — screens, navigation, API calls, i18n — is the app's own.
export default defineConfig({
  root: __dirname,
  plugins: [react()],
  define: { __DEV__: 'true', 'process.env.NODE_ENV': '"development"', global: 'globalThis' },
  resolve: {
    extensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.jsx', '.json'],
    alias: [
      { find: /^react-native$/, replacement: m('react-native.ts') },
      { find: 'react-native-keychain', replacement: m('keychain.ts') },
      { find: 'react-native-config', replacement: m('config.ts') },
      { find: '@react-native-firebase/messaging', replacement: m('messaging.ts') },
      { find: '@react-native-firebase/app', replacement: m('messaging.ts') },
      { find: '@react-native-community/geolocation', replacement: m('geolocation.ts') },
      { find: 'react-native-maps', replacement: m('maps.tsx') },
      { find: 'react-native-webview', replacement: m('webview.tsx') },
      { find: 'react-native-webrtc', replacement: m('webrtc.ts') },
      { find: 'react-native-image-picker', replacement: m('image-picker.ts') },
      { find: '@fb/shared-types/dist/call/peer', replacement: resolve(__dirname, '../../packages/shared-types/src/call/peer.ts') },
      { find: '@fb/shared-types/dist/call/client', replacement: resolve(__dirname, '../../packages/shared-types/src/call/client.ts') },
      { find: '@fb/shared-types/dist/chat-time', replacement: resolve(__dirname, '../../packages/shared-types/src/chat-time.ts') },
      { find: '@fb/shared-types', replacement: resolve(__dirname, '../../packages/shared-types/src/index.ts') },
      { find: /^react$/, replacement: resolve(appModules, 'react') },
      { find: /^react\/(.*)$/, replacement: resolve(appModules, 'react') + '/$1' },
    ],
    dedupe: ['react', 'react-dom'],
  },
  optimizeDeps: { esbuildOptions: { resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js'], loader: { '.js': 'jsx' } } },
  server: { fs: { allow: [resolve(__dirname, '../..')] } },
});
