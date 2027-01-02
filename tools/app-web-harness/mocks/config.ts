// react-native-config stand-in: values come from the harness (staging by default).
const Config: Record<string, string> = {
  API_BASE_URL: (import.meta as unknown as { env: Record<string, string> }).env.VITE_API_BASE_URL || 'https://staging-api.fatanpurbazaar.com',
  SOCKET_PATH: '/socket',
  // ?google in the address = a build that carries a Google Maps key
  GOOGLE_MAPS_KEY: typeof location !== 'undefined' && /[?&]google/.test(location.search) ? 'harness' : '',
  SITE_URL: 'https://staging.fatanpurbazaar.com',
};
export default Config;
