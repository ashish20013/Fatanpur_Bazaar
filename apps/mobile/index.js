import { AppRegistry } from 'react-native';
import { getMessaging, setBackgroundMessageHandler } from '@react-native-firebase/messaging';
import App from './src/App';

// what must ring is shown by PhoneAlerts.kt; the library only wants to hear that nothing is left to do here
setBackgroundMessageHandler(getMessaging(), async () => undefined);

AppRegistry.registerComponent('FatanpurBazaar', () => App);
