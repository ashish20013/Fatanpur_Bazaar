import { AppRegistry } from 'react-native';
import App from '../../apps/mobile/src/App';
import { openLink } from '../../apps/mobile/src/navigation/openLink';

Object.assign(globalThis, { __fbOpen: openLink }); // a flow opens a page the way a tapped notification does

AppRegistry.registerComponent('FatanpurBazaar', () => App);
AppRegistry.runApplication('FatanpurBazaar', { rootTag: document.getElementById('root') });
